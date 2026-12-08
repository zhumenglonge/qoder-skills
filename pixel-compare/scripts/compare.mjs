import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import sharp from 'sharp';

// 解析命令行参数
// 用法: node compare.mjs <图A> <图B> [--threshold 0.1] [--out diff.png] [--json]
function parseArgs(argv) {
    const opts = { threshold: 0.1, out: '', json: false, images: [] };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--threshold') {
            opts.threshold = Number(argv[++i]);
        } else if (arg === '--out') {
            opts.out = argv[++i];
        } else if (arg === '--json') {
            opts.json = true;
        } else {
            opts.images.push(arg);
        }
    }
    return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.images.length !== 2) {
    console.error('用法: node compare.mjs <图A> <图B> [--threshold 0.1] [--out diff.png] [--json]');
    process.exit(1);
}

const [fileA, fileB] = opts.images;
for (const f of [fileA, fileB]) {
    if (!fs.existsSync(f)) {
        console.error(`文件不存在: ${f}`);
        process.exit(1);
    }
}
if (!Number.isFinite(opts.threshold) || opts.threshold < 0 || opts.threshold > 1) {
    console.error('--threshold 需为 0~1 之间的数字');
    process.exit(1);
}

// 默认差异图输出到项目根目录的 .pixel-diff/ 隐藏目录: diff-<A名>-vs-<B名>.png
const defaultOut = path.join(
    process.cwd(),
    '.pixel-diff',
    `diff-${path.basename(fileA, path.extname(fileA))}-vs-${path.basename(fileB, path.extname(fileB))}.png`
);
const outPath = opts.out || defaultOut;

// 用 sharp 缩放图片到目标尺寸，返回 PNG 对象
async function resizeImage(filePath, targetW, targetH) {
    const resizedBuf = await sharp(filePath)
        .resize(targetW, targetH, { fit: 'fill' })
        .png()
        .toBuffer();
    return PNG.sync.read(resizedBuf);
}

// 读取原始尺寸
const metaA = await sharp(fileA).metadata();
const metaB = await sharp(fileB).metadata();

// 取最大宽高作为统一目标尺寸（尺寸不一致时按 fill 拉伸对齐）
const targetWidth = Math.max(metaA.width, metaB.width);
const targetHeight = Math.max(metaA.height, metaB.height);

const imgA = await resizeImage(fileA, targetWidth, targetHeight);
const imgB = await resizeImage(fileB, targetWidth, targetHeight);

// pixelmatch 像素级比对
const diff = new PNG({ width: targetWidth, height: targetHeight });
const mismatchedPixels = pixelmatch(
    imgA.data,
    imgB.data,
    diff.data,
    targetWidth,
    targetHeight,
    { threshold: opts.threshold }
);

const totalPixels = targetWidth * targetHeight;
const mismatchPercent = Number(((mismatchedPixels / totalPixels) * 100).toFixed(2));

// 确保输出目录存在（含 --out 自定义路径的父目录）
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, PNG.sync.write(diff));

const result = {
    imageA: { path: path.resolve(fileA), width: metaA.width, height: metaA.height },
    imageB: { path: path.resolve(fileB), width: metaB.width, height: metaB.height },
    normalizedTo: { width: targetWidth, height: targetHeight },
    resized:
        metaA.width !== targetWidth || metaA.height !== targetHeight ||
        metaB.width !== targetWidth || metaB.height !== targetHeight,
    threshold: opts.threshold,
    mismatchedPixels,
    totalPixels,
    mismatchPercent,
    diffPath: path.resolve(outPath),
};

if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
} else {
    console.log(`imageA: ${metaA.width} x ${metaA.height}  (${fileA})`);
    console.log(`imageB: ${metaB.width} x ${metaB.height}  (${fileB})`);
    if (result.resized) {
        console.log(`尺寸不一致，已拉伸归一化到 ${targetWidth} x ${targetHeight}（拉伸可能引入失真）`);
    }
    console.log(`threshold: ${opts.threshold}`);
    console.log(`不匹配像素数: ${mismatchedPixels} / ${totalPixels}`);
    console.log(`不匹配比例: ${mismatchPercent}%`);
    console.log(`差异图已保存到: ${outPath}`);
}
