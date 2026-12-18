// Derived from LX Music Desktop (lyswhut and contributors), Apache-2.0. See LICENSE and README.upstream.md.
// https://github.com/lyswhut/lx-music-desktop/blob/84b463818107c13933505d937519f3554225f537/src/main/modules/userApi/renderer/preload.js
// KingMusic: extracted crypto methods for the bounded byte bridge, without Electron.
import {createCipheriv,publicEncrypt,constants} from 'node:crypto';
export const lxCrypto={
        aesEncrypt(buffer, mode, key, iv) {
          const cipher = createCipheriv(mode, key, iv)
          return Buffer.concat([cipher.update(buffer), cipher.final()])
        },
        rsaEncrypt(buffer, key) {
          buffer = Buffer.concat([Buffer.alloc(128 - buffer.length), buffer])
          return publicEncrypt({ key, padding: constants.RSA_NO_PADDING }, buffer)
        },

}
