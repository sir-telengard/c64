const fs = require('node:fs');
const path = require('node:path');

// Publish only this explicit list. Research files and repository metadata stay local.
const files = [
  'index.html', 'script.js', 'mobile-ui.js', 'styles.css', 'favicon.ico',
  'Fonts/C64_Pro_Mono-STYLE.ttf', 'Fonts/C64_Pro-STYLE.ttf', 'Fonts/VT323-Regular.ttf',
  'telengard/index.html', 'telengard/player.js', 'telengard/style.css',
  'telengard/Telengard_1983_Avalon_Hill.d64'
];
const output = path.join(__dirname, 'dist');
for (const file of files) {
  const target = path.join(output, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(__dirname, file), target);
}
console.log(`Prepared ${files.length} website assets in dist, including Telengard.`);
