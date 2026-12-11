(function(){
const ZONES=[['engine','المحرك','ضمان شهر'],['brakes','الفرامل','ضمان 3 شهور'],['susp','التعليق','ضمان 3 شهور'],['elec','الكهرباء','ضمان شهر'],['ac','التكييف','ضمان شهر'],['body','الهيكل','']];
const CD={idle:['rgba(255,255,255,.04)','#6b7384'],work:['rgba(229,16,29,.30)','#ff4d55'],done:['rgba(52,211,153,.26)','#34d399']};
const CL={idle:['rgba(0,0,0,.03)','#b4bcc9'],work:['rgba(214,0,10,.18)','#d6000a'],done:['rgba(18,121,90,.22)','#12795a']};
let cnt=0;
function xray(st,o){o=o||{};st=st||{};const light=!!o.light,C=light?CL:CD,OC=light?'#1d2430':'#dfe6f1',u='x'+(++cnt);
const f=z=>C[st[z]||'idle'],g=z=>(st[z]&&st[z]!=='idle'&&!o.noglow)?` filter="url(#gl${u})"`:'';
const bs={idle:OC,work:C.work[1],done:C.done[1]}[st.body||'idle'];
const zn=(z,sh)=>{const a=f(z);return `<g${g(z)}>${sh.replace(/FILL/g,a[0]).replace(/STROKE/g,a[1])}</g>`};
let s=`<svg viewBox="0 0 640 290" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%" role="img" aria-label="أشعة العربية">
<defs><filter id="gl${u}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<pattern id="gr${u}" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="${light?'#000':'#fff'}" stroke-opacity=".05"/></pattern>
<linearGradient id="sc${u}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9fd1ff" stop-opacity="0"/><stop offset=".5" stop-color="#9fd1ff" stop-opacity=".18"/><stop offset="1" stop-color="#9fd1ff" stop-opacity="0"/></linearGradient></defs>
<rect width="640" height="290" fill="url(#gr${u})"/>${light?'':`<rect x="0" y="118" width="640" height="46" fill="url(#sc${u})"/>`}
<line x1="10" y1="244" x2="630" y2="244" stroke="${OC}" stroke-opacity=".15" stroke-dasharray="6 6"/>`;
s+=zn('engine','<path d="M46 172 L74 154 L232 130 L232 156 L122 156 L122 200 L46 200 Z" fill="FILL" stroke="STROKE" stroke-width="2" stroke-linejoin="round"/>');
s+=zn('susp','<path d="M118 200 A52 52 0 0 1 222 200 M418 200 A52 52 0 0 1 522 200" fill="none" stroke="STROKE" stroke-width="5" stroke-linecap="round"/>');
s+=zn('brakes','<circle cx="170" cy="200" r="27" fill="FILL" stroke="STROKE" stroke-width="3"/><circle cx="470" cy="200" r="27" fill="FILL" stroke="STROKE" stroke-width="3"/>');
s+=zn('elec','<path d="M296 92 l-12 22 h9 l-5 18 17 -25 h-10 l8 -15 z" fill="FILL" stroke="STROKE" stroke-width="2" stroke-linejoin="round"/>');
s+=zn('ac','<g fill="FILL" stroke="STROKE" stroke-width="2" stroke-linecap="round"><circle cx="352" cy="110" r="17"/><path d="M352 93 V127 M337 101 L367 119 M337 119 L367 101" fill="none"/></g>');
s+=`<g fill="none" stroke="${bs}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"${g('body')}>
<path d="M46 200 C36 188 36 176 46 172 L74 154 L232 130 L296 78 C330 66 392 64 426 72 L502 130 L580 144 C598 150 602 168 598 200"/><path d="M46 200 H118 M222 200 H418 M522 200 H598"/><path d="M118 200 A52 52 0 0 1 222 200 M418 200 A52 52 0 0 1 522 200"/></g>
<g fill="none" stroke="${OC}" stroke-opacity=".55" stroke-width="1.4" stroke-linejoin="round"><path d="M250 128 L298 88 L376 84 L376 128 Z M386 84 L420 84 L478 128 L386 128 Z"/><path d="M381 84 V200 M360 150 h14 M396 150 h14"/><path d="M52 164 L84 158 L86 168 L52 176 Z M592 150 L598 160 V176 L590 172 Z"/></g>
<g fill="none" stroke="${OC}" stroke-width="2"><circle cx="170" cy="200" r="42"/><circle cx="470" cy="200" r="42"/></g>
<g fill="none" stroke="${OC}" stroke-opacity=".6"><circle cx="170" cy="200" r="30"/><circle cx="470" cy="200" r="30"/><circle cx="170" cy="200" r="9"/><circle cx="470" cy="200" r="9"/></g>
<g stroke="${OC}" stroke-opacity=".35"><path d="M170 170 V230 M140 200 H200 M470 170 V230 M440 200 H500"/></g>`;
if(o.numbers!==false){const P={engine:[96,128],brakes:[170,152],susp:[470,146],elec:[294,64],ac:[374,70],body:[552,118]};
ZONES.forEach(([z],i)=>{const a=f(z),p=P[z],sel=o.sel===z;s+=`<g${o.hot?` style="cursor:pointer" onclick="selZone('${z}')"`:''}><circle cx="${p[0]}" cy="${p[1]}" r="${o.hot?15:12}" fill="${light?'#fff':'#0b0c0f'}" stroke="${sel?(light?'#000':'#fff'):a[1]}" stroke-width="${sel?4:2}"/><text x="${p[0]}" y="${p[1]+5}" text-anchor="middle" font-family="Cairo,Tahoma,sans-serif" font-weight="800" font-size="14" fill="${light?OC:'#f2f3f5'}">${i+1}</text></g>`})}
return s+'</svg>'}
window.XR={xray,ZONES,name:z=>(ZONES.find(x=>x[0]===z)||[0,''])[1],warr:z=>(ZONES.find(x=>x[0]===z)||[0,'',''])[2]};
})();
