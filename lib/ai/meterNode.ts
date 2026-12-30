/**
 * Carries the meter's scope across awaits on Node, and opens scopes for Convex Node actions.
 * Importing this file is what turns the scope on. Next routes use ./meterRoute.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { flushScope, installMeterStorage, newScope, runInScope, type MeterScope, type MeterScopeOptions } from "./meter";

installMeterStorage(new AsyncLocalStorage<MeterScope>());

/** Runs `fn` with every model call inside it recorded, and waits for the writes before returning. */
export async function withMeter<T>(options: MeterScopeOptions, fn: () => Promise<T>): Promise<T> {
  const scope = newScope(options);
  try {
    return await runInScope(scope, fn);
  } finally {
    await flushScope(scope);
  }
}
