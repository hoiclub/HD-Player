const fs = require('fs');
const path = require('path');

const KEEP_LOCALES = new Set(['en-US.pak', 'vi.pak']);

exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  if (!fs.existsSync(localesDir)) return;

  let removedCount = 0;
  for (const file of fs.readdirSync(localesDir)) {
    if (file.endsWith('.pak') && !KEEP_LOCALES.has(file)) {
      try {
        fs.unlinkSync(path.join(localesDir, file));
        removedCount++;
      } catch {
        // Ignore locked or missing locale file
      }
    }
  }
  if (removedCount > 0) {
    console.log(`  • Da loai bo ${removedCount} goi ngon ngu du thua de thu gon file .exe`);
  }
};
