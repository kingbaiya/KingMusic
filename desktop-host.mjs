import {supervise} from './src/server/supervisor.mjs'
process.env.KING_PORT='17323'
const stop=supervise({ready:()=>console.log('KM_DESKTOP_READY')})
process.stdin.resume()
process.stdin.once('end',()=>{stop();process.stdin.destroy()})
