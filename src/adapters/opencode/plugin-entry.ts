import { Plugin } from '@opencode/plugin'
import { cordonPlugin } from './plugin.js'

/**
 * The entry of the plugin OpenCode loads. `cordon plugin opencode` bundles
 * this file with the SDK left external and appends a default export built
 * from the two names exported here (src/adapters/opencode/install.ts).
 */
export { Plugin, cordonPlugin }
