import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';const s=fs.readFileSync(new URL('../dist/track-import.js',import.meta.url),'utf8'),ctx={URL,Set,Map,Number};vm.createContext(ctx);vm.runInContext(s.slice(0,s.indexOf('let importPreview=')),ctx);
test('Soundiiz/Exportify CSV accepts quoting, BOM, artist columns and duplicates without login',()=>{const d=ctx.parseTrackImport('\uFEFFTrack URI,Track Name,Artist Name(s),Album Name,Duration (ms)\nspotify:track:aaaaaaaaaaaaaaaaaaaaaa,"A, song",Artist,Album,180000\nspotify:track:aaaaaaaaaaaaaaaaaaaaaa,"A, song",Artist,Album,180000');assert.equal(d.items.length,1);assert.equal(d.duplicates,1);assert.equal(d.items[0].duration,180);assert.equal(d.items[0].title,'A, song');assert.equal(d.items[0].source,'spotify');assert.equal(d.items[0].playable,false);assert.equal(d.items[0].artists[0],'Artist')});
test('SoundCloud JSON preserves known track identity and full duration, ignoring account/history fields',()=>{const d=ctx.parseTrackImport(JSON.stringify([{id:42,title:'Song',duration:180000,user:{username:'Artist'},permalink_url:'https://soundcloud.com/artist/song',ip_addr:'192.0.2.1',access_token:'fixture-ignored'}]));assert.equal(d.items[0].id,'soundcloud:42');assert.equal(d.items[0].duration,180);assert.equal(d.items[0].playable,true);assert.ok(!JSON.stringify(d).includes('fixture-ignored'));assert.ok(!JSON.stringify(d).includes('192.0.2.1'))});
test('plain lists, semicolon CSV, and malformed input are handled explicitly',()=>{const plain=ctx.parseTrackImport('Artist — First song\nArtist — Second song\nArtist — First song');assert.equal(plain.items.length,2);assert.equal(plain.duplicates,1);const csv=ctx.parseTrackImport('title;artist;duration\n"Long\nTitle";Artist;3:20');assert.equal(csv.items[0].duration,200);assert.throws(()=>ctx.parseTrackImport('title,artist\n"unclosed,Artist'),/кавычка/);assert.throws(()=>ctx.parseTrackImport('{bad'),/JSON/)});

test('Spotify account export preserves separate playlists and shared tracks without copying account details',()=>{
 const track={trackName:'Song',artistName:'Artist',albumName:'Album',trackUri:'spotify:track:'+'a'.repeat(22)};
 const data=ctx.parseMusicLibraryImport(JSON.stringify({username:'fixture-private',playlists:[{name:'Evening',items:[{track}]},{name:'Morning',items:[{track}]}]}));
 assert.equal(data.playlists.length,2);assert.equal(data.playlists[0].title,'Evening');assert.equal(data.playlists[1].title,'Morning');assert.equal(data.playlists[1].items.length,1);assert.equal(data.items.length,1);assert.equal(data.items[0].source,'spotify');assert.ok(!JSON.stringify(data).includes('fixture-private'));
 const library=ctx.parseMusicLibraryImport(JSON.stringify({tracks:[{track:'Saved song',artist:'Artist',album:'Album'}]}),'spotify');assert.equal(library.items[0].title,'Saved song');assert.equal(library.items[0].importedFrom,'spotify');
});

test('copied favorites keep newest-first order and roll back when storage is full',()=>{
 const values=new Map();let reject=false;
 const c={crypto:{randomUUID:()=> 'fixture-playlist'},localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>{if(reject&&k==='soulroom.likes')throw Error('quota');values.set(k,v)},removeItem:k=>values.delete(k)},backupFavorites(){},sync(){}};
 vm.createContext(c);vm.runInContext(s.slice(0,s.indexOf('let importPreview=')),c);
 vm.runInContext("let tracks=[],likes=new Set(),ownPlaylists=[];function saveRemote(){localStorage.setItem('soulroom.saved',JSON.stringify(tracks))}function persistPlaylists(){localStorage.setItem('soulroom.playlists',JSON.stringify(ownPlaylists))}",c);
 c.saveImportedFavorites([{id:'new',title:'Newest'},{id:'old',title:'Older'}]);
 assert.equal(values.get('soulroom.likes'),'["old","new"]');
 reject=true;assert.throws(()=>c.saveImportedFavorites([{id:'failed',title:'No storage'}]),/места/);
 assert.equal(vm.runInContext('tracks.length',c),2);assert.equal(vm.runInContext('likes.has("failed")',c),false);
});
