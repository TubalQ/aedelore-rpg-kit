export const ACCEPTED_FORMATS: readonly string[];
export const MAX_INPUT_PIXELS: number;
export const WEBP_QUALITY: number;
export const WIKI_IMAGE_DIMENSION: number;
export const WIKI_IMAGE_DIR: string;

export function encodeWebp(input: Buffer, options: { maxDimension: number; animated: boolean }): Promise<Buffer>;

export function wikiImageName(now?: number, id?: string): string;

export function wikiImageUrl(name: string): string;
