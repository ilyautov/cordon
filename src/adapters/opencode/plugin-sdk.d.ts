/**
 * The SDK OpenCode resolves for its plugins when it loads them
 * (`@opencode/plugin`, 2.2.7). It is not installed here and nothing of Cordon
 * imports it at run time: the plugin entry is bundled with it left external,
 * and the plugin file uses `define` alone.
 */
declare module '@opencode/plugin' {
  export const Plugin: { define<T extends object>(plugin: T): T }
}
