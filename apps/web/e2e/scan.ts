import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import jsQR from "jsqr";

/**
 * The address the door code was drawn for: the club's, from its theme, when the checkout has one,
 * and the core's plain one when it does not. The same choice the build makes (scripts/theme.ts).
 */
export function doorAddress(): string {
  const clubs = fileURLToPath(new URL("../../../club/theme/theme.json", import.meta.url));
  const plain = fileURLToPath(new URL("../src/club-defaults/theme/theme.json", import.meta.url));
  return (JSON.parse(readFileSync(existsSync(clubs) ? clubs : plain, "utf8")) as { address: string }).address;
}

/**
 * Reads the door code the way a camera would: draws the picture as the browser shows it on
 * the organizer's door page into a canvas, and decodes the pixels. Null when it does not scan.
 */
export async function scanDoorCode(page: Page): Promise<string | null> {
  const { data, width, height } = await page.locator(".door-code").evaluate(async (element) => {
    const img = element as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.clientWidth;
    canvas.height = img.clientHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: Array.from(pixels.data), width: pixels.width, height: pixels.height };
  });
  return jsQR(Uint8ClampedArray.from(data), width, height)?.data ?? null;
}
