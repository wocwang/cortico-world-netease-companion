/** 平台判断集中在这里，其他模块不直接写 process.platform。 */
export type Platform = NodeJS.Platform;

export const isWindows = (platform: Platform = process.platform): boolean => platform === 'win32';
export const isMac = (platform: Platform = process.platform): boolean => platform === 'darwin';
/** 当前版本明确支持的系统；其他平台在 preflight 直接拒绝。 */
export const isSupported = (platform: Platform = process.platform): boolean => isWindows(platform) || isMac(platform);
