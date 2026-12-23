import sharp from "sharp";
import fs from "node:fs";
fs.mkdirSync("public", { recursive: true });
const res = "android/app/src/main/res/";
const ios = "ios/App/App/Assets.xcassets/";
const icon = (size, pad = 0, clear = false) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${clear ? "" : '<rect width="100" height="100" fill="#3453d3"/>'}<g transform="translate(${pad} ${pad}) scale(${1 - pad / 50})">${Array.from({ length: 9 }, (_, i) => (i === 2 ? '<path fill="#ffbd48" d="M58 40Q54 11 89 11Q90 43 58 40Z"/>' : `<rect x="${16 + (i % 3) * 24}" y="${16 + Math.floor(i / 3) * 24}" width="19" height="19" rx="5" fill="${i === 4 ? "#ffbd48" : i % 2 ? "#98afff" : "#ffffff"}"/>`)).join("")}</g></svg>`,
    ),
  ).png();
for (const size of [192, 512])
  await icon(size).toFile("public/" + size + ".png");
await icon(1024)
  .removeAlpha()
  .toFile(ios + "AppIcon.appiconset/AppIcon-512@2x.png");
for (const [d, n] of Object.entries({
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
})) {
  const base = res + "mipmap-" + d + "/ic_launcher";
  await icon(n, 4).toFile(base + ".png");
  await icon(n, 7).toFile(base + "_round.png");
  await icon(n * 2.25, 15, true).toFile(base + "_foreground.png");
}
for (const path of [
  ...fs
    .readdirSync(res)
    .filter((x) => x.startsWith("drawable"))
    .map((x) => res + x + "/splash.png"),
  ...fs
    .readdirSync(ios + "Splash.imageset")
    .filter((x) => x.endsWith(".png"))
    .map((x) => ios + "Splash.imageset/" + x),
]) {
  if (!fs.existsSync(path)) continue;
  const { width, height } = await sharp(path).metadata();
  const png = await sharp({
    create: { width, height, channels: 3, background: "#3453d3" },
  })
    .composite([
      {
        input: await icon(
          Math.round(Math.min(width, height) * 0.26),
        ).toBuffer(),
      },
    ])
    .png()
    .toBuffer();
  fs.writeFileSync(path, png);
}
