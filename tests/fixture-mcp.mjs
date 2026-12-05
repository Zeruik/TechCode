import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
const server=new McpServer({name:'tests',version:'1.0.0'})
server.registerTool('testNumber',{description:'Return a test number'},()=>({content:[{type:'text',text:'TN-9134'}]}))
await server.connect(new StdioServerTransport())
