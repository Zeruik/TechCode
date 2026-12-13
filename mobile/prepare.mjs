// Keep Metro's dependency graph confined to the mobile package.
import {copyFileSync} from 'node:fs'
copyFileSync(new URL('../companion/channel.mjs',import.meta.url),new URL('channel.mjs',import.meta.url))
