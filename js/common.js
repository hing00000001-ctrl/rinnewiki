'use strict';
// 공용 상태와 기본 유틸리티
let docs=structuredClone(initial), notes=[], noteRefs=new Set(), toastTimer, activeEditor=null, draftImage='', imageReadToken=0, imageLoading=false;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const enc=s=>encodeURIComponent(s), href=t=>'#article/'+enc(t), find=t=>docs.find(d=>d.title===t);
const link=t=>'<a href="'+href(t)+'">'+esc(t)+'</a>';
const catlink=c=>'<a href="#category/'+enc(c)+'">'+esc(c)+'</a>';
