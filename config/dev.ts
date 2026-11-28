import type { UserConfigExport } from "@tarojs/cli";
import { existsSync } from "fs";
import { resolve } from "path";

const wikiDirectory = resolve(__dirname, "../dist-v4");
const hasLocalWiki = existsSync(resolve(wikiDirectory, "wiki/manifest.json"));

export default {
   logger: {
    quiet: false,
    stats: true
  },
  mini: {},
  h5: {
    devServer: {
      ...(hasLocalWiki && {
        static: [{ directory: wikiDirectory, publicPath: '/upload/oni/v4', watch: false }]
      }),
      proxy: {
        ...(!hasLocalWiki && {
          '/upload/oni/v4': {
            target: 'https://wycode.cn',
            changeOrigin: true
          }
        }),
        '/api': {
          target: 'https://wycode.cn',
          changeOrigin: true,
          secure: false
        }
      }
    }
  }
} satisfies UserConfigExport<'webpack5'>
