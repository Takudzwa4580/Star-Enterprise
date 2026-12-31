import { markNotificationRead, reviewApproval, submitProductRequest } from './approvals';
import type { Context } from './core';
import { countStock, countTill, refundSale } from './corrections';
import { manageFinance } from './finance';
import { getReport, manageCreditor, recordExpense, updateSettings } from './operations';
import { postSales } from './posting';
import { manageProduct } from './products';
import { completeSale, getCheckoutRate } from './sales';
import { manageWorker } from './workers';

type Command = (ctx: Context, input: unknown) => Promise<unknown>;
// Enter waiting sales first, so balances and average costs are current before they are used.
const current =
  (run: Command, actions?: string[]): Command =>
  async (ctx, input) => {
    if (!actions || actions.includes(String((input as { action?: unknown } | null)?.action))) await postSales(ctx);
    return run(ctx, input);
  };

export const commands = {
  completeSale,
  countStock: current(countStock),
  countTill,
  getCheckoutRate,
  getReport,
  manageCreditor: current(manageCreditor, ['repay']),
  manageFinance: current(manageFinance, ['transfer']),
  manageProduct: current(manageProduct, ['stock']),
  manageWorker,
  markNotificationRead,
  postSales,
  recordExpense: current(recordExpense),
  refundSale: current(refundSale),
  reviewApproval,
  submitProductRequest,
  updateSettings,
};
export type CommandName = keyof typeof commands;
export const call = (ctx: Context, name: CommandName, data: unknown): Promise<unknown> => commands[name](ctx, data);
export { AppError } from './core';
export type { Report } from './operations';
export { MAX_LINES } from './money';
