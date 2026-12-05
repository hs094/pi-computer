import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Session } from './core.mjs';
export default function(pi: ExtensionAPI){
 let session: Session | undefined; let busy=false;
 const exclusive=async(fn:()=>Promise<any>)=>{if(busy)throw Error('Computer busy');busy=true;try{return await fn()}finally{busy=false}};
 const text=(s:string)=>({content:[{type:'text' as const,text:s}],details:{}});
 pi.registerCommand('computer',{description:'start, status, stop isolated desktop',handler:async(args,ctx)=>{try{await exclusive(async()=>{switch(args.trim()){case 'start':if(session)throw Error('Session already exists');if(!await ctx.ui.confirm('Start isolated VM?','Downloads Debian and installs desktop packages. Network egress is enabled.'))return;session=new Session(join(ctx.cwd,'.pi','proof'));await session.start(await readFile(new URL('../guest/setup.sh',import.meta.url)),await readFile(new URL('../guest/worker.py',import.meta.url)));ctx.ui.notify('Desktop ready: '+session.id,'info');break;case 'stop':if(session){await session.stop();session=undefined;}break;default:ctx.ui.notify(session?.id??'No desktop','info')}})}catch(e){ctx.ui.notify(String(e),'error')}}});
 pi.registerTool({name:'computer',label:'Computer',description:'Control isolated Linux desktop with screenshot coordinates; use screenshot first. Never enter real credentials.',parameters:Type.Object({type:Type.Union(['screenshot','move','click','double_click','type','key','scroll','wait'].map(x=>Type.Literal(x))),x:Type.Optional(Type.Integer()),y:Type.Optional(Type.Integer()),text:Type.Optional(Type.String()),key:Type.Optional(Type.String()),amount:Type.Optional(Type.Integer()),ms:Type.Optional(Type.Integer())}),async execute(_id,a){return exclusive(async()=>{if(!session)throw Error('User must run /computer start');const b=await session.action(a);return {content:[{type:'image' as const,data:b.toString('base64'),mimeType:'image/png'}],details:{}}})}});
 pi.registerTool({name:'computer_record',label:'Record desktop',description:'Start or stop recording. Stop exports MP4 and evidence manifest locally. Ask user before recording sensitive data.',parameters:Type.Object({operation:Type.Union([Type.Literal('start'),Type.Literal('stop')])}),async execute(_id,a,_signal,_update,ctx){return exclusive(async()=>{if(!session)throw Error('No desktop');if(a.operation==='start'&&!await ctx.ui.confirm('Record desktop?','Video may contain sensitive information.'))return text('Recording declined');return text(await session.record(a.operation==='start'))})}});
 pi.on('session_shutdown',async()=>{if(session&&!busy){try{await session.stop()}catch{ /* manual cleanup documented */ }}});
}
