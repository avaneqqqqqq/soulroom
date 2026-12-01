const fs=require('node:fs'),path=require('node:path');
const target=path.resolve(__dirname,'../build/ffmpeg.exe');
if(!fs.existsSync(target)){
 const binary=require('ffmpeg-static');
 if(!binary||!fs.existsSync(binary))throw Error('FFmpeg is missing; run npm ci before building.');
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(binary,target);
 const license=binary+'.LICENSE';if(fs.existsSync(license))fs.copyFileSync(license,target+'.LICENSE');
}
