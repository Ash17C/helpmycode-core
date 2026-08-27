export function loadPlugin(name: string): unknown {
  return require(name);
}

export async function loadDynamic(path: string): Promise<unknown> {
  return import(path);
}

export function unsafeEval(code: string): unknown {
  // eslint-disable-next-line no-eval
  return eval(code);
}
