# Tidal Archive · 潮汐档案

**[打开在线星图 · Launch the atlas ↗](https://alt-s25.github.io/tidal-archive/)**　 · 　[直达金色星环 · Aurelia](https://alt-s25.github.io/tidal-archive/#aurelia)

> 最早的探测器把这片圆形云墙误认成一座岛。直到第七天，岛屿向东漂移了三百公里。  
> —— 涅瑞亚，第 01 号观测手记

![涅瑞亚的风眼、浅海和夜半球上的极光](docs/cover.jpg)

**一部可以亲手转动的星际旅行手记。** 从轨道上探访五颗虚构的行星，读完十五份观测记录，或在昼夜交界处拍一张壁纸。星球由浏览器实时绘制，声音按所在星球合成。提供中文和英文界面。

*An interactive field journal of five imaginary worlds. Follow a storm, trace the rings of a gas giant, or photograph an ocean after dark. WebGL 2 and Web Audio, with no runtime dependencies or external requests.*

## 第一次出发 · First flight

打开声音，点击 **探索星球**，镜头会对准涅瑞亚的风眼。试着拖动球面找出下一处标记。想把它当作会动的桌面风景，可以回到星球全貌，按 **A** 开始巡航，再按 **F** 进入全屏。

<p align="center">
  <img src="docs/flyby.webp" width="840" alt="A short flight from Nerea to Vesper, captured with the real-time renderer">
</p>

| 航站 | 可以试试 | 直达地址后缀 |
| --- | --- | --- |
| 01　Nerea · 涅瑞亚 | 穿过蓝绿色的浅海，找到白昼之眼 | [`#nerea`](https://alt-s25.github.io/tidal-archive/#nerea) |
| 02　Pyra · 烬原 | 切到背光面，沿着红热的裂隙追踪熔岩 | [`#pyra`](https://alt-s25.github.io/tidal-archive/#pyra) |
| 03　Isolde · 伊瑟 | 转向高纬度，等极光拂过冰盖 | [`#isolde`](https://alt-s25.github.io/tidal-archive/#isolde) |
| 04　Aurelia · 奥蕾莉亚 | 放大环影带，观察星环投在云顶的阴影 | [`#aurelia`](https://alt-s25.github.io/tidal-archive/#aurelia) |
| 05　Vesper · 暮汐 | 让恒星沉到地平线下，看夜光海亮起来 | [`#vesper`](https://alt-s25.github.io/tidal-archive/#vesper) |

## 本地运行 · Run locally

在项目根目录启动任意静态服务器。如果已经安装 Python 3，运行

~~~sh
python -m http.server 8000 --bind 127.0.0.1
~~~

用支持 WebGL 2 的浏览器打开 [本地首页](http://127.0.0.1:8000/) 或 [直接飞往奥蕾莉亚](http://127.0.0.1:8000/#aurelia)。网页所需的资源均已包含在仓库中。打开声音需要一次点击。

**GitHub Pages**　将本目录内容放在仓库根目录，确保 `index.html` 与 `README.md` 同级。到 **Settings → Pages** 选择 **Deploy from a branch**，设置为 `main` 分支的 `/ (root)` 并保存。项目使用相对路径，无需构建命令。发布后复制地址栏中的链接，即可分享当前星球。

**单文件离线版**　安装 Node.js 后，在项目根目录执行下列命令。生成的 `standalone.html` 内含字体、脚本和所有贴图，可直接双击打开。

~~~sh
node tools/standalone.mjs
~~~

*Serve the repository root, or publish it directly with GitHub Pages. To build a portable offline copy, run the Node command above and open `standalone.html`. Use a WebGL 2 browser. Select EN in the top bar to switch languages.*

## 操作 · Controls

鼠标拖动或单指滑动可以旋转星球。滚轮或双指捏合控制距离，双击回到初始视角。点击左上角标志可查看操作提示。

| 按键 | 中文 | English |
| --- | --- | --- |
| `1` – `5`　·　`←` `→` | 直达星球，或切换相邻星球、观测点 | Select world or step through worlds and notes |
| `M`　·　`A` | 打开星图，切换自动巡航 | System map / auto tour |
| `L`　·　`S` | 切换光照、声音 | Change phase / toggle sound |
| `+` `−`　·　`R` | 缩放、重新定位 | Zoom / recenter |
| `P`　·　`H` | 进入摄影模式，隐藏或恢复界面 | Photo mode / hide or show controls |
| `Space`　·　`F` | 暂停动态、切换全屏 | Pause motion / fullscreen |
| `Esc` | 返回上一级或停止巡航 | Back or stop tour |

摄影模式的 **保存壁纸** 会按当前画幅重新渲染一张无界面的 PNG，长边最高 3840 像素，取决于设备的图形能力。竖屏打开即可拍摄手机壁纸。隐藏界面后轻触画面可以恢复工具栏。

![奥蕾莉亚的星环、风暴和环影](docs/aurelia.jpg)

## 画面是怎样生成的 · Inside the renderer

- [space.js](src/space.js) 在一个 WebGL 2 片元着色器中求球面坐标，采样高度、断层和云量，再根据入射光绘出浅滩、云影、极光与大气边缘。星环单独计算与视线的交点，处理前后遮挡和投影。
- [app.js](src/app.js) 让相机、观测点和导出画面共用同一套坐标。底部五枚缩略图在启动时用同一着色器绘制。
- [worlds.js](src/worlds.js) 存放初始视角、经纬度和双语手记。要写一个新地点，可在对应星球的 `sites` 中加入一行经度、纬度、中英文名称和中英文正文。
- [sound.js](src/sound.js) 用 Web Audio 合成随航站变化的环境声和交互提示音。打开网页时默认静音。
- [tools/](tools/) 包含地形、星尘、云旋和气态巨星条纹的生成脚本。所有行星、地点与手记均属虚构，尺度及光照服务于画面构图。

### 重新生成贴图 · Optional texture bake

网页直接读取 [assets/](assets/) 中的 WebP。仅在想改造星球表面时才需要安装以下依赖。第一次可以指定另一个输出目录，保留仓库里的原始贴图。

~~~sh
python -m pip install numpy opencv-python Pillow
python tools/bake.py preview-textures
~~~

省略 `preview-textures` 会将五张贴图重新写入 `assets/`。完整生成时会在内存中处理多张 4096 × 2048 的浮点图像。

### 字体 · Type

本地附带的 [Italiana](assets/fonts/italiana-OFL.txt) 和 [Manrope](assets/fonts/manrope-OFL.txt) 均遵循 SIL Open Font License 1.1。中文使用系统字体。
