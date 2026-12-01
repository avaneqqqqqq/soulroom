function artistLinks(track) {
  if (!['yandex','spotify','soundcloud'].includes(track.source)) return esc(artist(track));
  return (track.artists||[]).map(name=>{
    const entry=track.artistList?.find(a=>a.name?.toLowerCase()===name.toLowerCase());
    return '<button type="button" class="artist-link" data-artist-name="'+esc(name)+'" data-artist-source="'+esc(track.source)+'" data-artist-id="'+esc(entry?.id||'')+'">'+esc(name)+'</button>';
  }).join(', ');
}
