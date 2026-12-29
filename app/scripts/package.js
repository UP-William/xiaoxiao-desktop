'use strict';

const path = require('node:path');
const { packager } = require('@electron/packager');

const projectDir = path.resolve(__dirname, '..');
const outDir = path.join(projectDir, 'dist');
const appName = '小小桌面';

async function main() {
  const appPaths = await packager({
    dir: projectDir,
    out: outDir,
    name: appName,
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    prune: true,
    asar: true,
    icon: path.join(projectDir, 'assets', 'icon.ico'),
    extraResource: [
      path.join(projectDir, 'native'),
      path.join(projectDir, 'assets'),
    ],
    ignore: [
      /^\/test($|\/)/,
      /^\/scripts($|\/)/,
      /^\/dist($|\/)/,
      /^\/native($|\/)/,
      /^\/assets($|\/)/,
      /^\/README\.md$/i,
    ],
    win32metadata: {
      CompanyName: '小小桌面',
      FileDescription: '程序使用时长监视与系统状态桌面小组件',
      ProductName: appName,
      InternalName: appName,
      OriginalFilename: `${appName}.exe`,
    },
  });

  console.log(appPaths.join('\n'));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
