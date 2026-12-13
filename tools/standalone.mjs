// Build a portable edition with only Node built-ins. No network access required.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root));
const uri = (file, mime) => 'data:' + mime + ';base64,' + read(file).toString('base64');
const fonts = ['italiana', 'manrope'];
const notices = fonts.map((name) => read('assets/fonts/' + name + '-OFL.txt').toString());
const css = read('styles.css')
  .toString()
  .replace(/assets\/fonts\/[a-z-]+\.woff2/g, (file) => uri(file, 'font/woff2'));
const scripts = [];
const html = read('index.html')
  .toString()
  .replace('assets/orbit.svg', () => uri('assets/orbit.svg', 'image/svg+xml'))
  .replace(/<link\s+rel="stylesheet"\s+href="styles.css"\s*\/?>/, () => '<style>' + css + '</style>')
  .replace(/<script defer src="(src\/[\w.-]+)"><\/script>/g, (_, file) => {
    const js = read(file)
      .toString()
      .replace(/assets\/[a-z]+\.webp/g, (src) => uri(src, 'image/webp'));
    // Inline scripts run synchronously. Move the program after the body markup.
    scripts.push('<script>\n' + js + '\n</script>');
    return '';
  });

if (scripts.length !== 4 || html.includes('href="styles.css"')) {
  throw new Error('The document structure changed. Check the asset selectors.');
}
const output = process.argv[2] || fileURLToPath(new URL('standalone.html', root));
writeFileSync(
  output,
  html.replace('</body>', () => scripts.join('\n') + '</body>') +
    '\n<!--\n' +
    notices.join('\n') +
    '\n-->\n',
);
console.log('Standalone edition:', output);
