import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Compile only the login and authorized playback methods, never the SDK's HTTP server.
export async function buildNetease() {
  const base = '@neteasecloudmusicapienhanced/api';
  const names = [
    'login_qr_key',
    'login_qr_create',
    'login_qr_check',
    'login_status',
    'register_xeapikey',
    'song_url_v1',
  ];
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: [
        "const request = require('" + base + "/util/request.js')",
        "const {cookieToJson} = require('" + base + "/util/index.js')",
        "const deviceId = require('crypto').randomUUID().replace(/-/g,'')",
        "const call = fn => (data={}) => fn({...data, deviceId, cookie:{...cookieToJson(data.cookie||''),deviceId}, timeout:data.timeout||12000, randomCNIP:false},request)",
        'exports.setPublicKey = request.setPublicKey',
        ...names.map(
          (n) =>
            'exports.' +
            n +
            " = call(require('" +
            base +
            '/module/' +
            n +
            ".js'))",
        ),
      ].join('\n'),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    outfile: 'src/server/netease-sdk.cjs',
    drop: ['console'],
    legalComments: 'eof',
    define: { 'process.env.NETEASE_COOKIE': "''" },
    plugins: [
      {
        name: 'local-account',
        setup(b) {
          b.onLoad(
            { filter: /[\\/]api[\\/](util|module)[\\/].+\.js$/ },
            async ({ path }) => {
              const name = path.split(/[\\/]/).pop();
              let contents = await readFile(path, 'utf8');
              if (name.startsWith('register_checktoken_'))
                contents =
                  "exports.getToken=async()=>{throw Error('Unsupported endpoint')}";
              if (name === 'logger.js')
                contents = 'module.exports = new Proxy({}, {get:()=>()=>{}})';
              if (name === 'request.js') {
                contents = contents
                  .replace(
                    /const anonymous_token =[^]*?return xeapi_public_key\s*}/,
                    "const anonymous_token=''; let key; const loadXeapiPublicKey=()=>key;",
                  )
                  .replace(
                    'let settings = {',
                    'let settings = { maxRedirects:0, proxy:false,',
                  )
                  .replace(
                    "const { PacProxyAgent } = require('pac-proxy-agent')",
                    'const PacProxyAgent = undefined',
                  );
                if (contents.includes('xeapiPublicKeyPath'))
                  throw Error('SDK cache adapter mismatch');
                contents +=
                  '\nmodule.exports.setPublicKey = value => {key=value}';
              }
              if (name === 'register_xeapikey.js')
                contents = contents.replace(
                  'proxy: false,',
                  'proxy:false, timeout:8000, maxRedirects:0,',
                );
              if (name === 'song_url_v1.js') {
                contents = contents
                  .replace(
                    /const \{\s*matchID,[^]*?const data =/,
                    'const data =',
                  )
                  .replace(
                    /if \(query.unblock[^]*?if \(data.level/,
                    'if (data.level',
                  );
                if (contents.includes('matchID'))
                  throw Error('SDK adapter mismatch');
              }
              return { contents };
            },
          );
        },
      },
    ],
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await buildNetease();
