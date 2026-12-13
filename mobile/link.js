import {parseQR,session} from './transport.mjs'
export const connect=(text,callbacks)=>session(parseQR(text),callbacks,WebSocket)
