import type { RenderedImage } from "@resvg/resvg-js";
import UPNG from "upng-js";

// 将 Resvg 渲染的 32 位 RGBA 像素量化为标准 256 色带透明通道 PNG-8，
// 保持原分辨率与抗锯齿透明边缘，同时在各平台下确定性输出紧凑体积。
export function encodeQuantizedPng(
	rendered: RenderedImage,
	colors = 256,
): Buffer {
	const { pixels, width, height } = rendered;
	const rgba = pixels.buffer.slice(
		pixels.byteOffset,
		pixels.byteOffset + pixels.byteLength,
	) as ArrayBuffer;
	return Buffer.from(UPNG.encode([rgba], width, height, colors));
}
