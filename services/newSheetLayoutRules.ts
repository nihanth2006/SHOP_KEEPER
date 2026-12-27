import { APP_COLUMN_WIDTH } from '@/services/newCurtainIntroRules';

export const DIALOG_MIN_WIDTH = 768;
const DIALOG_WIDTH = 440;
const SIDE_MARGIN = 8;

/** Phones (and narrow windows): a sheet docked to the bottom, inside the app's column. Tablets and desktops: a centred dialog. */
export function sheetLayout(windowWidth: number, windowHeight: number): { dialog: boolean; width: number; maxHeight: number } {
  const dialog = windowWidth >= DIALOG_MIN_WIDTH;
  const width = dialog ? DIALOG_WIDTH : Math.max(0, Math.min(windowWidth, APP_COLUMN_WIDTH) - SIDE_MARGIN * 2);
  return { dialog, width, maxHeight: Math.round(windowHeight * (dialog ? 0.8 : 0.88)) };
}
