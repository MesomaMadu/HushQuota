import {start} from '../src/server.mjs';
if(process.argv.includes('--small'))process.env.HUSHQUOTA_MODEL='small';
await start();
