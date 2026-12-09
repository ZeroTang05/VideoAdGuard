/**
 * 打包浏览器扩展源代码压缩包，供 Chrome / Edge / Firefox 插件市场源代码审核使用。
 * 仅收录可完整复现扩展构建的源码、配置与资源，排除 node_modules、builds、服务端及临时文件。
 */

const fs = require('fs');
const path = require('path');
const archiver = require('archiver');

const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'builds');

// 必需的顶层文件与构建脚本
const REQUIRED_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'webpack.config.js',
  'scripts/build.js',
  'LICENSE',
  'README.md',
  'README.en.md',
];

// 必需的源码与静态资源目录
const REQUIRED_DIRS = [
  'src',
  'manifests',
  '_locales',
  'icons',
];

// 排除系统垃圾文件与不参与扩展打包的单元测试文件
const IGNORED_BASENAMES = new Set(['.DS_Store', 'Thumbs.db']);

function isIgnoredFile(name) {
  return IGNORED_BASENAMES.has(name) || name.endsWith('.test.ts');
}

/** 校验必需路径是否存在，缺失时立即终止打包。 */
function assertRequiredPaths() {
  for (const relPath of [...REQUIRED_FILES, ...REQUIRED_DIRS]) {
    const fullPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`缺少源代码打包必需路径: ${relPath}`);
    }
  }
}

/** 递归收集目录下所有有效文件的相对路径，保证输出顺序确定。 */
function collectDirFiles(relDir) {
  const fullDir = path.join(ROOT_DIR, relDir);
  const entries = fs.readdirSync(fullDir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  const files = [];

  for (const entry of entries) {
    if (isIgnoredFile(entry.name)) continue;
    const relPath = path.join(relDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectDirFiles(relPath));
    } else if (entry.isFile()) {
      files.push(relPath);
    }
  }
  return files;
}

/** 生成面向插件商店审核员的构建复现说明。 */
function createBuildInstructions(version) {
  return `# VideoAIGuard v${version} Source Code Build Instructions

## Environment

- Node.js: ${process.version} (Node.js 20+ recommended)
- Package manager: npm (lockfile included: \`package-lock.json\`)
- OS: macOS / Linux / Windows

## Build Steps

\`\`\`bash
npm ci
npm run build
\`\`\`

You can also build a single target directly:

\`\`\`bash
npm run build:firefox
npm run build:chrome
\`\`\`

## Output Locations

- Firefox unpacked extension: \`builds/firefox/\`
- Firefox packaged zip: \`builds/VideoAIGuard-firefox-v${version}.zip\`
- Chrome / Edge unpacked extension: \`builds/chrome/\`
- Chrome / Edge packaged zip: \`builds/VideoAIGuard-chrome-v${version}.zip\`

## Notes

- \`webpack.config.js\` compiles TypeScript from \`src/\` with \`ts-loader\` and swaps \`./services/audio\` to \`audio.firefox.ts\` or \`audio.chrome.ts\` per browser target via \`NormalModuleReplacementPlugin\`.
- Only browser extension source files required to reproduce the submitted build are included in this archive.
`;
}

/** 创建源代码 ZIP 压缩包。 */
function packSourceArchive(outputPath, files, buildGuideContent) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outputPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => resolve(archive.pointer()));
    output.on('error', reject);
    archive.on('error', reject);
    archive.on('warning', (warning) => {
      if (warning.code !== 'ENOENT') reject(warning);
    });

    archive.pipe(output);

    for (const relPath of files) {
      const zipName = relPath.split(path.sep).join('/');
      archive.file(path.join(ROOT_DIR, relPath), { name: zipName });
    }
    archive.append(buildGuideContent, { name: 'SOURCE_BUILD.md' });
    archive.finalize();
  });
}

async function main() {
  assertRequiredPaths();

  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const version = packageJson.version;
  if (!version) {
    throw new Error('package.json 中缺少 version 字段');
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const files = [
    ...REQUIRED_FILES,
    ...REQUIRED_DIRS.flatMap((dir) => collectDirFiles(dir)),
  ];
  const outputName = `VideoAIGuard-source-v${version}.zip`;
  const outputPath = path.join(OUTPUT_DIR, outputName);
  if (fs.existsSync(outputPath)) {
    fs.unlinkSync(outputPath);
  }

  const totalBytes = await packSourceArchive(outputPath, files, createBuildInstructions(version));
  console.log(`✅ 源代码审核包已生成: builds/${outputName}`);
  console.log(`📦 共收录 ${files.length + 1} 个文件（含 SOURCE_BUILD.md），大小 ${Math.round(totalBytes / 1024)} KB`);
}

main().catch((error) => {
  console.error('❌ 源代码打包失败:', error.message);
  process.exit(1);
});
