import { markNotificationRead, reviewApproval, submitProductRequest } from './approvals';
import type { Context } from './core';
import { manageFinance } from './finance';
import { getReport, manageCreditor, recordExpense, updateSettings } from './operations';
import { postSales } from './posting';
import { manageProduct } from './products';
import { completeSale, getCheckoutRate } from './sales';
import { manageWorker } from './workers';

export const commands = {
  completeSale,
  getCheckoutRate,
  getReport,
  manageCreditor,
  manageFinance,
  // Post waiting sales first so new stock is averaged with the stock actually left.
  manageProduct: async (ctx: Context, input: unknown) => {
    if ((input as { action?: unknown } | null)?.action === 'stock') await postSales(ctx);
    return manageProduct(ctx, input);
  },
  manageWorker,
  markNotificationRead,
  postSales,
  recordExpense,
  reviewApproval,
  submitProductRequest,
  updateSettings,
};
export type CommandName = keyof typeof commands;
export const call = (ctx: Context, name: CommandName, data: unknown): Promise<unknown> => commands[name](ctx, data);
export { AppError } from './core';
export type { Report } from './operations';
export { MAX_LINES } from './money';
