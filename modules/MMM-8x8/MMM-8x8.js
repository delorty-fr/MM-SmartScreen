/* Magic Mirror
 * Module: MagicMirror-8x8-Module
 *
 * MIT Licensed.
 */

Module.register('MMM-8x8', {
  defaults: {
    iconsPerPage: 20
  },
  loaded: false,
  prop: {
    icons: [],
    pageIndex: 0,
    lastPageIndex: 0,
    catIconsCount: 0,
    currentIcon: null,
    selectedIcon: null,
    categories: [],
    iconAnimationIndex: 0,
    currentCategoryName: null,
    playAnimation: true,
    searchQuery: '',   // current text in the search box (a persistent name filter)
    isLoading: true,   // full-screen spinner — ONLY for the very first paint
    isSaving: false,   // AWS push in flight — localized dim+spinner, never blanks the UI
    isPoweredOff: false, // panel switched off remotely — current preview blanks out
    isPowerBusy: false,  // power on/off request in flight — disables the power button
    brightness: 3,       // active brightness level (1=low, 2=med, 3=high)
    isBrightnessBusy: false, // brightness request in flight
    brightnessMenuOpen: false, // the popup brightness/power menu is visible
    UPDATE_DOM_ANIMATION_TRANSITION: 0,
  },
  // Cached DOM references + animation registries so interactions can mutate in place
  // instead of rebuilding the whole module subtree via updateDom().
  refs: {},
  iconPreviews: [],   // [{ icon, gridEl }] for the selectable grid
  gridAnimated: [],   // grid preview elements whose icon.isAnimation (repainted each tick)
  topAnimated: [],    // top-panel preview elements whose icon.isAnimation
  // Material Symbols Rounded glyphs (our vendored woff2 has no ligatures — address by codepoint).
  ICONS: {
    search: String.fromCodePoint(0xe8b6),
    close: String.fromCodePoint(0xe5cd),
    pause: String.fromCodePoint(0xe034),
    play: String.fromCodePoint(0xe037),    // play_arrow
    apply: String.fromCodePoint(0xe5c8),   // arrow_forward (set / upload)
    power: String.fromCodePoint(0xe8ac),   // power_settings_new (switch panel on/off)
    brightnessLow:  String.fromCodePoint(0xe1ad),  // brightness_low  (level 1)
    brightnessMed:  String.fromCodePoint(0xe1c6),  // brightness_medium (level 2)
    brightnessHigh: String.fromCodePoint(0xe1ac),  // brightness_high (level 3)
  },
  getStyles: function () {
    // material-symbols.css (vendored font) first, so this module's CSS can still size the icons.
    return ['material-symbols.css', `${this.name}.css`, 'spinkit.css', 'font-awesome.css']
  },
  start: function () {
    Log.info('Starting module: ' + this.name)
    this.refs = {}
    this.iconPreviews = []
    this.gridAnimated = []
    this.topAnimated = []
    // Hand the Lambda url/key (from config.js env refs) to the node helper before any request.
    this.sendSocketNotification('8x8_CONFIG', {
      lambdaUrl: this.config.lambdaUrl,
      lambdaApiKey: this.config.lambdaApiKey,
    })
    this.initProps()
    setInterval(
      this.update.bind(this),
      500
    );
  },
  update: function () {
    // Advance the LED animation and repaint cells IN PLACE on every on-screen animated preview.
    // No DOM creation, no updateDom() — so animations keep running even while an icon is
    // selected or a save is in flight (they used to freeze because a full rebuild would have
    // destroyed the "set" button mid-gesture).
    if (!this.prop.playAnimation) return
    this.prop.iconAnimationIndex += 1
    if (this.prop.iconAnimationIndex > 100) {
      this.prop.iconAnimationIndex = 0
    }
    const index = this.prop.iconAnimationIndex
    const repaint = (gridEl) => {
      if (gridEl && gridEl._cells && gridEl._icon && gridEl._icon.isAnimation) {
        this.paintCells(gridEl, gridEl._icon, index)
      }
    }
    this.gridAnimated.forEach(repaint)
    this.topAnimated.forEach(repaint)
  },
  initProps: function () {
    this.sendGetCategories()
    this.sendGetCurrentIcon()
  },
  // --- I/O ----------------------------------------------------------------------------------------
  sendGetCurrentIcon: function() {
    this.sendSocketNotification("8x8_GET_ICON")
  },
  sendGetCategories: function() {
    this.sendSocketNotification('8x8_GET_CATEGORIES')
  },
  sendUpdateIcon: function() {
    if (this.prop.selectedIcon == null) return;   // guard: nothing selected
    this.sendSetIconByName(this.prop.selectedIcon.name)
  },
  // Push an icon to the panel by name (the only thing the ESP needs — it resolves the name
  // to raw icon data). Used by the "set" button.
  sendSetIconByName: function(name) {
    if (!name) return;
    this.sendSocketNotification('8x8_UPDATE_ICON', { iconRef: name });
  },
  // Toggle the LED panel power. The Lambda remembers the last icon + brightness, so these are just
  // power commands — switching on restores the remembered icon at the last set brightness.
  togglePower: function() {
    if (this.prop.isPowerBusy) return;   // guard: a power request is already in flight
    this.prop.isPowerBusy = true
    this.updateBrightnessMenu()
    this.sendSocketNotification(this.prop.isPoweredOff ? '8x8_POWER_ON' : '8x8_POWER_OFF')
  },
  // Commit the current brightness level to the backend. Called on slider RELEASE (not during the
  // drag) so sliding stays smooth and doesn't spam the Lambda.
  commitBrightness: function(level) {
    if (level < 1 || level > 3) return
    this.prop.isBrightnessBusy = true
    this.sendSocketNotification('8x8_SET_BRIGHTNESS', { brightness: level })
  },
  // Open/close the popup brightness+power menu. While open, a document-level click listener closes
  // it on any outside click (clicks on the trigger or inside the panel are ignored).
  toggleBrightnessMenu: function() {
    this.setBrightnessMenuOpen(!this.prop.brightnessMenuOpen)
  },
  setBrightnessMenuOpen: function(open) {
    this.prop.brightnessMenuOpen = open
    if (this.refs.brightnessMenu) this.refs.brightnessMenu.classList.toggle('open', open)
    if (this.refs.brightnessButton) this.refs.brightnessButton.classList.toggle('menu-open', open)
    if (open) {
      // Defer so the click that opened the menu doesn't immediately close it.
      this._menuOutsideClick = (e) => {
        if (this.refs.brightnessMenu && this.refs.brightnessMenu.contains(e.target)) return
        if (this.refs.brightnessButton && this.refs.brightnessButton.contains(e.target)) return
        this.setBrightnessMenuOpen(false)
      }
      setTimeout(() => document.addEventListener('click', this._menuOutsideClick), 0)
    } else if (this._menuOutsideClick) {
      document.removeEventListener('click', this._menuOutsideClick)
      this._menuOutsideClick = null
    }
  },
  // --- color helpers (RGBA floats 0..1 -> hex) ----------------------------------------------
  componentToHex: function (c) {
    // Round to nearest (not truncate) so the legacy float path matches the optimized
    // "rrggbb" format, which is likewise round(c*255). Off by at most 1/255 either way.
    const hex = Math.round(c * 255).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  },
  rgbToHex: function (r, g, b) {
    return this.componentToHex(r) + this.componentToHex(g) + this.componentToHex(b);
  },
  // True when the search box holds a filter that should be applied to the shown icons.
  hasQuery: function () {
    return (this.prop.searchQuery || '').trim() !== ''
  },
  refreshCurrentPageIcons: function () {
    // Show a spinner in the grid area only — the nav bar / top panel / play button stay put.
    this.setGridLoading()

    const startIndex = this.config.iconsPerPage * this.prop.pageIndex
    const endIndex = startIndex + this.config.iconsPerPage - 1

    // With a query, the page is a name-filtered slice (scoped to the current category, or all
    // categories when none is selected); otherwise it's the plain current-category page.
    if (this.hasQuery()) {
      this.sendSocketNotification('8x8_SEARCH', {
        query: this.prop.searchQuery.trim(),
        category: this.prop.currentCategoryName || null,
        startIndex,
        endIndex
      });
    } else {
      this.sendSocketNotification('8x8_GET_CAT_ICONS', {
        category: this.prop.currentCategoryName,
        startIndex,
        endIndex
      });
    }
  },
  // Load the current category unfiltered (fetches its icon count, then page 0).
  reloadCategory: function () {
    this.prop.icons = []
    this.prop.catIconsCount = 0
    this.prop.lastPageIndex = 0
    this.setGridLoading()
    this.sendSocketNotification('8x8_GET_CAT_DETAILS', this.prop.currentCategoryName)
  },
  // --- search -------------------------------------------------------------------------------------
  onSearchInput: function (value) {
    this.prop.searchQuery = value
    this.updateClearButton()
    clearTimeout(this._searchDebounce)
    this._searchDebounce = setTimeout(this.applyFilter.bind(this), 300)
  },
  clearSearch: function () {
    clearTimeout(this._searchDebounce)
    this.prop.searchQuery = ''
    if (this.refs.searchInput) this.refs.searchInput.value = ''
    this.updateClearButton()
    this.applyFilter()
  },
  // Show the "x" clear button only when there's something to clear.
  updateClearButton: function () {
    if (this.refs.clearBtn) {
      this.refs.clearBtn.style.visibility = this.prop.searchQuery ? 'visible' : 'hidden'
    }
  },
  // (Re)load the current view from page 0 — filtered if there's a query, else the full category.
  applyFilter: function () {
    this.prop.pageIndex = 0
    if (this.hasQuery()) {
      this.refreshCurrentPageIcons()   // filtered page (its own match count)
    } else if (this.prop.currentCategoryName) {
      this.reloadCategory()            // filter removed -> show the whole category again
    } else {
      this.prop.icons = []
      this.renderGrid()                // no category and no query -> empty grid
    }
  },
  setCurrentCategory: function (categoryName) {
    this.prop.currentCategoryName = categoryName

    // Move the active-category highlight surgically (no full rebuild).
    if (this.refs.catButtons) {
      Object.keys(this.refs.catButtons).forEach(name => {
        this.refs.catButtons[name].className = (name === categoryName) ? 'currentCatNav-action' : ''
      })
    }

    this.prop.pageIndex = 0
    this.prop.selectedIcon = null
    this.renderTopPanel()

    // The search filter persists across category switches: re-apply it to the new category.
    // It only stops when the box is cleared (x button or emptied text).
    if (this.hasQuery()) {
      this.refreshCurrentPageIcons()
    } else {
      this.reloadCategory()
    }
  },
  socketNotificationReceived: function (notification, payload) {
    try {
      if (notification === "8x8_GET_ICON_RESP") {
        if (payload != null) {
          this.prop.currentIcon = payload
        }
        // The current-icon GET is the second leg of a save, a power/brightness change, or the
        // first-load readback. The browser readback returns the real icon plus `poweredOff` and
        // `brightness`, so derive on/off + level from it (a fresh page load reflects a panel left
        // off — showing the last icon dimmed/frozen).
        this.prop.isSaving = false
        this.prop.isPoweredOff = !!(payload && payload.poweredOff)
        this.prop.isPowerBusy = false
        this.prop.brightness = (payload && payload.brightness != null) ? payload.brightness : 3
        this.prop.isBrightnessBusy = false
        this.updateBrightnessMenu()
        if (this.refs.selectedGridEl) {
          this.refs.selectedGridEl.classList.remove('selected')
          this.refs.selectedGridEl = null
        }
        this.renderTopPanel()
      } else if (notification === "8x8_POWER_RESP") {
        // Panel switched off: blank the current preview and reflect the off state.
        this.prop.isPoweredOff = true
        this.prop.isPowerBusy = false
        this.updateBrightnessMenu()
        this.renderTopPanel()
      } else if (notification === "8x8_POWER_ON_RESP") {
        // Switched on: the Lambda restored the remembered icon + brightness — pull it to refresh
        // the preview. isPowerBusy stays true until that readback lands (see 8x8_GET_ICON_RESP).
        this.sendGetCurrentIcon()
      } else if (notification === "8x8_BRIGHTNESS_RESP") {
        // Level POST succeeded. Keep the local (optimistic) value — do NOT re-GET: a readback can
        // hit an eventually-consistent DynamoDB replica that still holds the previous level and
        // would make the slider snap back. The icon itself didn't change, so nothing else needs a
        // refresh; just clear the busy flag.
        this.prop.isBrightnessBusy = false
        this.updateBrightnessMenu()
      } else if (notification === "8x8_UPDATE_ICON_RESP") {
        // POST succeeded; keep isSaving true (current icon stays dimmed) until the follow-up
        // GET returns the freshly-set icon.
        this.prop.selectedIcon = null
        this.sendGetCurrentIcon()
      } else if (notification === "8x8_GET_ICONS_RESP") {
        if (payload != null && Array.isArray(payload)) {
          this.prop.icons = payload
        }
        this.renderGrid()
      } else if (notification === "8x8_SEARCH_RESP") {
        if (payload != null) {
          this.prop.catIconsCount = payload.iconsCount
          this.prop.lastPageIndex = Math.max(0, Math.ceil(this.prop.catIconsCount / this.config.iconsPerPage) - 1)
          this.prop.icons = Array.isArray(payload.icons) ? payload.icons : []
          this.renderGrid()
        }
      } else if (notification === "8x8_GET_CAT_DETAILS_RESP") {
        if (payload != null) {
          this.prop.iconAnimationIndex = 0
          this.prop.catIconsCount = payload.iconsCount
          this.prop.lastPageIndex = Math.ceil(this.prop.catIconsCount / this.config.iconsPerPage) - 1
          this.refreshCurrentPageIcons()
        }
      } else if (notification === "8x8_GET_CATEGORIES_RESP") {
        if (payload != null) {
          this.prop.categories = payload
          // First real data: swap the first-paint spinner for the full chrome (builds refs).
          this.prop.isLoading = false
          this.updateDom(this.prop.UPDATE_DOM_ANIMATION_TRANSITION)
          // Select the first category by default so the grid isn't empty on load.
          if (!this.prop.currentCategoryName && payload.length > 0) {
            this.setCurrentCategory(payload[0])
          }
        }
      } else if (notification === "ERROR") {
        this.prop.isSaving = false
        // Power/brightness state is unchanged by a failed request — just clear the in-flight flags
        // so the popup controls are usable again for a retry.
        this.prop.isPowerBusy = false
        this.prop.isBrightnessBusy = false
        this.updateBrightnessMenu()
        if (this.refs.topPanel) {
          // Re-enable the set button and un-dim the current icon so the user can retry.
          this.renderTopPanel()
        } else {
          this.prop.isLoading = false
          this.updateDom(this.prop.UPDATE_DOM_ANIMATION_TRANSITION)
        }
      }
    } catch (e) {
      console.error(e)
    }
  },
  // --- rendering: cells -------------------------------------------------------------------------
  // Repaint the 64 existing cell nodes of a grid in place (no DOM creation).
  paintCells: function (gridEl, icon, animationIndex) {
    const cells = gridEl._cells
    let frame = 0
    if (icon.isAnimation) {
      frame = animationIndex % icon.body.icons.length
    }
    const leds = icon.body.icons[frame]

    let row = 0
    for (let i = 0; i < 64; i++) {
      const col = i % 8
      if (i !== 0 && col === 0) {
        row += 1
      }
      const cell = cells[i]
      const px = leds[row] ? leds[row][col] : null
      // Resolve the cell to a CSS color, supporting both icon formats so sources can
      // migrate independently:
      //   - optimized: "rrggbb" hex string (off pixel = null)
      //   - legacy:    [r,g,b,a] floats 0..1 (off = absent / fewer than 3 / alpha <= 0)
      let color = null
      if (typeof px === 'string') {
        color = '#' + px
      } else if (px != null && px.length >= 3 && !(px.length >= 4 && px[3] <= 0)) {
        color = '#' + this.rgbToHex(px[0], px[1], px[2])
      }
      if (color == null) {
        cell.className = cell._baseClass + ' icon-cell-hidden'
        cell.style.backgroundColor = ''
      } else {
        cell.className = cell._baseClass
        cell.style.backgroundColor = color
      }
    }
  },
  // --- DOM ---------------------------------------------------------------------------------------
  buildCatNavBar: function () {
    const catNavDivWrapper = document.createElement('div')
    catNavDivWrapper.className = 'catNavBarWrapper'

    const catNavDiv = document.createElement('div')
    catNavDiv.className = 'catNavBar'
    this.refs.catButtons = {}
    this.prop.categories?.forEach(catName => {
      let switchCatButton = document.createElement('button');
      switchCatButton.textContent = catName;

      if(catName === this.prop.currentCategoryName) {
        switchCatButton.className = "currentCatNav-action"
      }

      switchCatButton.onclick = function () {
        this.setCurrentCategory(catName);
      }.bind(this);
      this.refs.catButtons[catName] = switchCatButton
      catNavDiv.appendChild(switchCatButton)
    })

    catNavDivWrapper.appendChild(catNavDiv)
    this.refs.catNavBar = catNavDiv

    return catNavDivWrapper
  },
  buildIconPreview: function (icon, selectable, size) {

    if(icon == null) {
      icon = {
        id: 0,
        name: "",
        category_name: "",
        isAnimation: false,
        body: {
          icons: [[[],[],[],[],[],[],[],[]]]
        }
      }
    }

    const gridContainer = document.createElement('div');
    gridContainer.className = 'iconPreview ' + 'iconPreview-' + size;
    if (icon.name) {
      gridContainer.title = icon.name.trim();   // native tooltip on hover
    }

    const cells = []
    for (let i = 0; i < 64; i++) {
      const cell = document.createElement('div');
      cell._baseClass = "icon-cell-" + size
      cell.className = cell._baseClass
      cells.push(cell)
      gridContainer.appendChild(cell);
    }
    // Keep the cell nodes + source icon on the element so animations can repaint in place.
    gridContainer._cells = cells
    gridContainer._icon = icon
    this.paintCells(gridContainer, icon, this.prop.iconAnimationIndex)

    if(selectable) {
      gridContainer.onclick = function () {
        this.selectIcon(icon, gridContainer)
      }.bind(this);
    }

    return gridContainer
  },
  // Surgical selection: move the highlight + refresh only the top panel. The 20-grid list and
  // its scroll position are untouched.
  selectIcon: function (icon, gridEl) {
    if (this.prop.isSaving) return
    this.prop.selectedIcon = icon
    if (this.refs.selectedGridEl && this.refs.selectedGridEl !== gridEl) {
      this.refs.selectedGridEl.classList.remove('selected')
    }
    gridEl.classList.add('selected')
    this.refs.selectedGridEl = gridEl
    this.renderTopPanel()
  },
  buildCurrentIconPreview: function (icon, saving) {
    let currentIconPreviewsDiv = document.createElement('div');
    currentIconPreviewsDiv.className = 'currentIconPreview'
    if (saving) {
      currentIconPreviewsDiv.classList.add('saving')
    }
    if(icon == null) {
        let loadingDiv = document.createElement('div');
        loadingDiv.className = 'sk-pulse'
        currentIconPreviewsDiv.appendChild(loadingDiv)
    } else {
      const grid = this.buildIconPreview(icon, false, 'medium')
      currentIconPreviewsDiv.appendChild(grid)
      if (icon.isAnimation) {
        this.topAnimated.push(grid)
      }
      if (saving) {
        let loadingDiv = document.createElement('div');
        loadingDiv.className = 'sk-pulse'
        currentIconPreviewsDiv.appendChild(loadingDiv)
      }
    }
    return currentIconPreviewsDiv
  },
  // Reusable circular icon button: a Material Symbols Rounded glyph in a transparent circle.
  // opts: { icon, onClick, accent (colored variant), disabled, extraClass }
  buildIconButton: function (opts) {
    const btn = document.createElement('button')
    // Most glyphs come from the subset Rounded font; a few (e.g. power_settings_new) only exist
    // in the full Outlined font, so allow opting into it per-button via `outlined`.
    let cls = 'iconButton ' + (opts.outlined ? 'material-symbols-outlined' : 'material-symbols-rounded')
    if (opts.accent) cls += ' iconButton--accent'
    if (opts.extraClass) cls += ' ' + opts.extraClass
    btn.className = cls
    btn.textContent = opts.icon
    if (opts.disabled) btn.disabled = true
    if (opts.onClick) btn.onclick = opts.onClick
    return btn
  },
  buildSetButton: function () {
    const btn = this.buildIconButton({
      icon: this.ICONS.apply,
      accent: true,   // the "set" button is the coloured variant
      extraClass: 'upload-action',
      disabled: this.prop.selectedIcon == null || this.prop.isSaving,
      onClick: function () {
        if (this.prop.selectedIcon == null || this.prop.isSaving) return
        this.prop.isSaving = true
        this.renderTopPanel()   // dim the current icon + spinner, disable this button
        this.sendUpdateIcon()
      }.bind(this)
    })
    this.refs.setButton = btn
    return btn
  },
  buildSearchBar: function () {
    const wrap = document.createElement('div')
    wrap.className = 'searchBarWrapper'

    const field = document.createElement('div')
    field.className = 'searchBarField'

    const searchIcon = document.createElement('span')
    searchIcon.className = 'searchIcon material-symbols-rounded'
    searchIcon.textContent = this.ICONS.search

    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'searchBar'
    input.placeholder = ''
    input.value = this.prop.searchQuery
    input.oninput = function (e) {
      this.onSearchInput(e.target.value)
    }.bind(this)
    this.refs.searchInput = input

    const clearBtn = document.createElement('button')
    clearBtn.className = 'searchClear material-symbols-outlined'
    clearBtn.textContent = this.ICONS.close
    clearBtn.onclick = this.clearSearch.bind(this)
    this.refs.clearBtn = clearBtn

    field.appendChild(searchIcon)
    field.appendChild(input)
    field.appendChild(clearBtn)
    wrap.appendChild(field)

    this.updateClearButton()
    return wrap
  },
  buildTopPanel: function () {
    let topDiv = document.createElement('div');
    topDiv.className = 'top-panel'
    this.refs.topPanel = topDiv
    this.renderTopPanel()
    return topDiv
  },
  // Rebuild ONLY the top panel from prop (cheap: 1-2 grids). Resets the top-panel animation
  // registry so the animation loop keeps repainting the right previews.
  renderTopPanel: function () {
    const topDiv = this.refs.topPanel
    if (!topDiv) return
    topDiv.innerHTML = ''
    this.topAnimated = []

    // Reserve space below for the floating clear button only while an icon is selected.
    if (this.prop.selectedIcon != null) topDiv.classList.add('has-selection')
    else topDiv.classList.remove('has-selection')

    if (this.prop.selectedIcon != null) {
      // Newly-selected icon, with a clear (x) button beneath it to unselect.
      const selCol = document.createElement('div')
      selCol.className = 'selectedColumn'
      selCol.appendChild(this.buildCurrentIconPreview(this.prop.selectedIcon, false))
      selCol.appendChild(this.buildClearSelectionButton())
      topDiv.appendChild(selCol)
      topDiv.appendChild(this.buildSetButton());
    }
    if (this.prop.isPoweredOff) {
      // Panel is off: keep showing the last icon, but frozen on its first frame (NOT registered
      // for animation) and dimmed via the `poweredOff` class.
      const offCol = document.createElement('div')
      offCol.className = 'currentIconPreview poweredOff'
      const grid = this.buildIconPreview(this.prop.currentIcon, false, 'medium')
      this.paintCells(grid, grid._icon, 0)   // repaint on frame 0 (grid._icon is null-safe)
      offCol.appendChild(grid)
      topDiv.appendChild(offCol)
    } else {
      topDiv.appendChild(this.buildCurrentIconPreview(this.prop.currentIcon, this.prop.isSaving))
    }
  },
  // Persistent top-right trigger button. Lives on the module root (not the top panel, which is
  // rebuilt) so it stays put across re-renders. Clicking opens the brightness/power popup; its
  // glyph reflects the current level (dimmed when the panel is off).
  buildBrightnessButton: function () {
    const btn = this.buildIconButton({
      icon: this.ICONS.brightnessHigh,
      outlined: true,   // brightness/power glyphs live in the full Outlined font
      extraClass: 'brightness-action',
      onClick: this.toggleBrightnessMenu.bind(this)
    })
    this.refs.brightnessButton = btn
    this.updateBrightnessButton()
    return btn
  },
  // Reflect the active level on the trigger glyph; dimmed via `powered-off` when the panel is off.
  updateBrightnessButton: function () {
    const btn = this.refs.brightnessButton
    if (!btn) return
    const glyphs = { 1: this.ICONS.brightnessLow, 2: this.ICONS.brightnessMed, 3: this.ICONS.brightnessHigh }
    btn.textContent = glyphs[this.prop.brightness] || this.ICONS.brightnessHigh
    btn.classList.toggle('powered-off', this.prop.isPoweredOff)
  },
  // Popup panel below the trigger: a vertical slider (3 levels) + a power toggle. Built once on the
  // module root and shown/hidden via the `open` class. The slider is disabled while the panel is off.
  buildBrightnessMenu: function () {
    // getDom() rebuilds the subtree from scratch — drop any outside-click listener from a prior
    // build and start closed so a stale listener can't leak or fire on a detached node.
    if (this._menuOutsideClick) { document.removeEventListener('click', this._menuOutsideClick); this._menuOutsideClick = null }
    this.prop.brightnessMenuOpen = false

    const menu = document.createElement('div')
    menu.className = 'brightness-menu'
    menu.onclick = (e) => e.stopPropagation()   // clicks inside never bubble to the outside-close

    const label = document.createElement('div')
    label.className = 'brightness-menu-label'
    this.refs.brightnessLabel = label

    const slider = document.createElement('input')
    slider.type = 'range'
    slider.min = '1'; slider.max = '3'; slider.step = '1'
    slider.className = 'brightness-slider'
    // Live feedback while dragging — update local state + glyph/label only, NO network call.
    slider.oninput = () => {
      this.prop.brightness = parseInt(slider.value, 10)
      this.updateBrightnessButton()
      this.updateBrightnessLabel()
    }
    // Commit on release (mouseup / touchend / keyboard commit) — this is the debounce.
    slider.onchange = () => this.commitBrightness(parseInt(slider.value, 10))
    this.refs.brightnessSlider = slider

    const powerBtn = this.buildIconButton({
      icon: this.ICONS.power,
      outlined: true,
      extraClass: 'brightness-menu-power',
      onClick: this.togglePower.bind(this)
    })
    this.refs.menuPowerButton = powerBtn

    menu.appendChild(label)
    menu.appendChild(slider)
    menu.appendChild(powerBtn)
    this.refs.brightnessMenu = menu
    this.updateBrightnessMenu()
    return menu
  },
  updateBrightnessLabel: function () {
    if (!this.refs.brightnessLabel) return
    const names = { 1: 'Low', 2: 'Med', 3: 'High' }
    this.refs.brightnessLabel.textContent = this.prop.isPoweredOff ? 'Off' : (names[this.prop.brightness] || 'High')
  },
  // Sync the whole popup (slider value + disabled, label, power button state) with prop.
  updateBrightnessMenu: function () {
    if (this.refs.brightnessSlider) {
      this.refs.brightnessSlider.value = String(this.prop.brightness || 3)
      this.refs.brightnessSlider.disabled = this.prop.isPoweredOff
    }
    if (this.refs.menuPowerButton) {
      this.refs.menuPowerButton.disabled = this.prop.isPowerBusy
      this.refs.menuPowerButton.classList.toggle('powered-off', this.prop.isPoweredOff)
    }
    this.updateBrightnessLabel()
    this.updateBrightnessButton()
  },
  buildClearSelectionButton: function () {
    return this.buildIconButton({
      icon: this.ICONS.close,
      extraClass: 'clearSelection-action',
      onClick: this.clearSelection.bind(this)
    })
  },
  // Unselect the pending icon so only the current icon is shown.
  clearSelection: function () {
    if (this.prop.isSaving) return
    this.prop.selectedIcon = null
    if (this.refs.selectedGridEl) {
      this.refs.selectedGridEl.classList.remove('selected')
      this.refs.selectedGridEl = null
    }
    this.renderTopPanel()
  },
  buildCatIcons: function () {
    let previewDiv = document.createElement('div');
    previewDiv.className = 'catIcons'

    let prevIconPageButton = document.createElement('button');
    prevIconPageButton.className = 'material-symbols-outlined pageNav-action';
    prevIconPageButton.textContent = '\ue5cb';   // Material Symbols codepoint: chevron_left
    prevIconPageButton.onclick = function () {
        this.prop.pageIndex = this.prop.pageIndex - 1;
        this.refreshCurrentPageIcons();
    }.bind(this);
    this.refs.prevBtn = prevIconPageButton

    let nextIconPageButton = document.createElement('button');
    nextIconPageButton.className = 'material-symbols-outlined pageNav-action';
    nextIconPageButton.textContent = '\ue5cc';   // Material Symbols codepoint: chevron_right
    nextIconPageButton.onclick = function () {
        this.prop.pageIndex = this.prop.pageIndex + 1;
        this.refreshCurrentPageIcons();
    }.bind(this);
    this.refs.nextBtn = nextIconPageButton

    const page = document.createElement('div')
    page.className = 'iconPreviewPage'
    this.refs.iconPreviewPage = page

    previewDiv.appendChild(prevIconPageButton)
    previewDiv.appendChild(page)
    previewDiv.appendChild(nextIconPageButton)

    this.renderGrid()

    return previewDiv
  },
  // Show a spinner in the grid area without destroying the surrounding chrome.
  setGridLoading: function () {
    const page = this.refs.iconPreviewPage
    if (!page) return
    page.innerHTML = ''
    this.iconPreviews = []
    this.gridAnimated = []
    this.refs.selectedGridEl = null
    const pulse = document.createElement('div')
    pulse.className = 'sk-pulse'
    page.appendChild(pulse)
  },
  // (Re)populate ONLY the icon grid from prop.icons, rebuilding the animation registry and
  // restoring the selection highlight if the selected icon is on this page.
  renderGrid: function () {
    const page = this.refs.iconPreviewPage
    if (!page) return
    page.innerHTML = ''
    this.iconPreviews = []
    this.gridAnimated = []
    this.refs.selectedGridEl = null

    ;(this.prop.icons || []).forEach(icon => {
      const grid = this.buildIconPreview(icon, true, 'small')
      if (this.prop.selectedIcon != null && this.prop.selectedIcon === icon) {
        grid.classList.add('selected')
        this.refs.selectedGridEl = grid
      }
      this.iconPreviews.push({ icon, gridEl: grid })
      if (icon.isAnimation) {
        this.gridAnimated.push(grid)
      }
      page.appendChild(grid)
    })

    if (this.refs.prevBtn) this.refs.prevBtn.disabled = this.prop.pageIndex === 0
    if (this.refs.nextBtn) this.refs.nextBtn.disabled = this.prop.pageIndex === this.prop.lastPageIndex
  },
  getDom: function () {
    let moduleDiv = document.createElement('div');
    moduleDiv.className = 'MM8x8';
    this.refs = { moduleDiv }

    if(this.prop.isLoading) {
        let loadingDiv = document.createElement('div');
        loadingDiv.className = 'sk-pulse'
        moduleDiv.appendChild(loadingDiv)
        return moduleDiv
    }

    // Play/pause animation button — hidden for now (animation stays on via prop.playAnimation).
    // Un-comment to show the top-right toggle again; all the on/off logic (update(), the
    // playAnimation prop) remains intact.
    // const playPauseAnimationButton = this.buildIconButton({
    //   icon: this.prop.playAnimation ? this.ICONS.pause : this.ICONS.play,
    //   extraClass: 'playAnimation-action',
    //   onClick: function () {
    //     this.prop.playAnimation = !this.prop.playAnimation
    //     // Toggle the glyph surgically; the animation loop reads prop.playAnimation directly.
    //     playPauseAnimationButton.textContent = this.prop.playAnimation ? this.ICONS.pause : this.ICONS.play
    //   }.bind(this)
    // })
    // this.refs.playBtn = playPauseAnimationButton
    // moduleDiv.appendChild(playPauseAnimationButton)

    moduleDiv.appendChild(this.buildBrightnessButton())
    moduleDiv.appendChild(this.buildBrightnessMenu())
    moduleDiv.appendChild(this.buildSearchBar())
    moduleDiv.appendChild(this.buildTopPanel())
    moduleDiv.appendChild(this.buildCatNavBar())
    moduleDiv.appendChild(this.buildCatIcons())

    return moduleDiv
  },
})
