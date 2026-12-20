import {fileURLToPath} from 'node:url'
export default {resolve:{alias:{'@lab':fileURLToPath(new URL('./local',import.meta.url)),'@':fileURLToPath(new URL('./src',import.meta.url))}}}
