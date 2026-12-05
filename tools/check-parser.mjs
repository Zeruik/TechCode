// The UMD build takes "require" as a function argument. Its relative imports
// are invisible to esbuild and later resolve against the Electron entry file.
export const parserAlias={'jsonc-parser':'jsonc-parser/lib/esm/main.js'}

export function checkParser(result){
  const inputs=Object.keys(result.metafile.inputs).map(p=>p.replaceAll('\\','/'))
  const code=result.outputFiles[0].text
  if(inputs.some(p=>p.includes('jsonc-parser/lib/umd/'))||
    !inputs.some(p=>p.endsWith('jsonc-parser/lib/esm/impl/parser.js'))||
    /["']\.\/impl\/(?:format|edit|scanner|parser|string-intern)(?:\.js)?["']/.test(code)){
    throw Error('插件配置解析器未完整打包，已停止构建。请检查 jsonc-parser 的 ESM 入口。')
  }
}
