const fs = require('fs').promises;
const path = require('path');

// Source = a flat folder of icon JSONs (e.g. icons/icons/, extracted from icons.zip; gitignored).
// Target = the categorized output (icons/categories/ by default) that node_helper.js reads.
// Both are overridable as CLI arguments (resolved from the CWD); otherwise they default to this
// script's folder, so it still runs regardless of where it's invoked from:
//   node categorize-icons.js [sourceDir] [targetDir]
// e.g.  unzip icons.zip -d icons && node categorize-icons.js              (defaults)
//       node categorize-icons.js /path/to/flat-icons /path/to/categories  (custom dirs)
const sourceDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'icons');
const targetBaseDir = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, 'categories');


// Ensure the target base directory exists
fs.mkdir(targetBaseDir, { recursive: true }).catch(err => console.error('Error ensuring base directory:', err));

// Object to store file names and their categories
const categoryMap = {};
// Object to store key-value pairs of filenames (without extensions) and their categories
const fileCategoryMap = {};
// Array of { name, nameLower, category, file } powering partial-name search in node_helper.js
const nameIndex = [];

(async () => {

    try {
        // Read all files in the source directory
        const files = await fs.readdir(sourceDir);

        for (const file of files) {
            const filePath = path.join(sourceDir, file);

            // Ensure it's a JSON file
            if (path.extname(file).toLowerCase() === '.json') {
                try {
                    // Read and parse the JSON file
                    const data = await fs.readFile(filePath, 'utf8');
                    let json = JSON.parse(data);

                    // Determine category
                    let category = json.category_name || '';
                    category = category.toLowerCase()
                    if(category === '' || category === "my" || category === "popular" || category === "recent") {
                        category = "other"
                    }

                    // The icon is copied unchanged — this script only sorts icons into category
                    // folders. Any pixel-format conversion is a separate concern (see optimize.js).

                    const categoryDir = path.join(targetBaseDir, category);

                    const fileNameWithoutExt = path.basename(file, path.extname(file));
                    // Add to category map
                    if (!categoryMap[category]) {
                        categoryMap[category] = [];
                    }
                    categoryMap[category].push(fileNameWithoutExt);

                    // Add to file-category map
                    fileCategoryMap[fileNameWithoutExt] = category;

                    // Add to the name search index
                    if (typeof json.name === 'string') {
                        nameIndex.push({ name: json.name, nameLower: json.name.toLowerCase(), category, file });
                    }

                    // Create the category directory if it doesn't exist
                    await fs.mkdir(categoryDir, { recursive: true });

                    const targetPath = path.join(categoryDir, file);
                    fs.writeFile(targetPath, JSON.stringify(json, null, 2), 'utf8', (err) => {
                        if (err) {
                            console.error('Error writing to file', err);
                        } else {
                            console.log('JSON file created or replaced successfully!');
                        }
                    });
                                        
                    console.log(`Copied ${file} to ${categoryDir}`);
                } catch (err) {
                    console.error(`Error processing file ${file}:`, err);
                }
            }
        }

        // Write the category map to a JSON file
        const mapFilePath = path.join(targetBaseDir, 'category_map.json');
        await fs.writeFile(mapFilePath, JSON.stringify(categoryMap, null, 4));
        console.log(`Category map saved to ${mapFilePath}`);

        // Sort file-category map by numeric keys
        const sortedFileCategoryMap = Object.keys(fileCategoryMap)
            .sort((a, b) => parseFloat(a) - parseFloat(b))
            .reduce((acc, key) => {
                acc[key] = fileCategoryMap[key];
                return acc;
            }, {});

        // Write the sorted file-category map to a JSON file
        const fileCategoryMapPath = path.join(targetBaseDir, 'file_category_map.json');
        await fs.writeFile(fileCategoryMapPath, JSON.stringify(sortedFileCategoryMap, null, 4));
        console.log(`File-category map saved to ${fileCategoryMapPath}`);

        // Write the name search index (loaded directly by node_helper.js)
        const nameIndexPath = path.join(targetBaseDir, 'name_index.json');
        await fs.writeFile(nameIndexPath, JSON.stringify(nameIndex));
        console.log(`Name index saved to ${nameIndexPath} (${nameIndex.length} icons)`);

    } catch (err) {
        console.error('Error reading source directory or processing files:', err);
    }
})();