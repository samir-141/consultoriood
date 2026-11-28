import { registerHooks } from "node:module";

// Node strips TypeScript directly, but its ESM resolver does not append ".ts"
// to the extensionless imports used by the Next/bundler configuration.
// These hooks are scoped to backend tests; they do not change the app build.
const projectRoot = new URL("../../", import.meta.url);
const withTsExtension = (value) => (/\.[cm]?[jt]sx?$/.test(value) ? value : `${value}.ts`);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(withTsExtension(new URL(specifier.slice(2), projectRoot).href), context);
    }
    if (specifier.startsWith(".")) {
      return nextResolve(withTsExtension(specifier), context);
    }
    return nextResolve(specifier, context);
  },
});
