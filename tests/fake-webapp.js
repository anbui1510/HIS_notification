/**
 * Webapp giả: cùng chữ và cách bày với trang Hội chẩn liên khoa, dữ liệu hoàn toàn bịa.
 * `layout`: "table" dùng <table>, "grid" dùng <div>, vì không biết webapp thật dùng cách nào.
 */
import http from 'node:http';

export async function startWebapp() {
  const app = {
    layout: 'table',
    pageSize: 3,
    loggedIn: true,
    down: false,
    showUrgentTag: true,
    bell: null,
    loads: 0,
    invites: [],
  };
  const server = http.createServer((req, res) => {
    if (app.down) return req.socket.destroy();
    if (req.url.startsWith('/api')) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(app));
    }
    app.loads += 1;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { app, port: server.address().port, close: () => server.close() };
}

/** Một phiếu bịa. `done` là danh sách khoa đã trả lời. */
let serial = 0;
export function invite(over = {}) {
  serial += 1;
  return {
    mhs: `00000${1000 + serial}`,
    name: `BỆNH NHÂN GIẢ ${serial}`,
    time: '06:51',
    from: 'Hồi sức Ngoại',
    to: ['Dược'],
    done: [],
    urgent: false,
    diagnosis: 'Bệnh giả định; mổ khẩn (16/12)',
    ...over,
  };
}

const PAGE = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Webapp giả</title>
<style>body{margin:0;font:14px sans-serif}header{height:60px;display:flex;justify-content:flex-end}.row{display:grid;grid-template-columns:40px 90px 200px 260px 170px 340px 80px}</style>
<body><div id="app"></div><script>
const pad=n=>String(n).padStart(2,'0');const d=new Date();const today=pad(d.getDate())+'/'+pad(d.getMonth()+1)+'/'+d.getFullYear();
let page=0,data;
const cell=(t,x)=>t==='table'?'<td>'+x+'</td>':'<div>'+x+'</div>';
function row(i,n,t){
  const cells=[n,'<b>'+i.time+'</b><div>'+today+'</div>',
   '<div><b>'+i.name+'</b></div><code>MHS: '+i.mhs+'</code><div>NS: 01-01-2020 <a href="#">Xem HIS</a></div><span class="tag">'+(i.done.length?'Đang HC (1 phần)':'Chờ báo tin')+'</span>'+(i.urgent&&data.showUrgentTag?'<span class="tag red">KHẨN</span>':''),
   '<div><b>Chẩn đoán:</b> '+i.diagnosis.split(';').join('<br>')+'</div><div>VẤN ĐỀ MỜI HC:</div><div>Nội dung giả</div>',
   '<div>Khoa mời:</div><div><b>'+i.from+'</b></div><div>Khoa được mời:</div>'+i.to.map(x=>'<span class="tag">'+x+'</span>').join(''),
   i.to.map(x=>'<div class="box"><b>'+x+'</b>'+(i.done.includes(x)?'<span><i class="pi pi-check"></i>Đã HC</span><div>BS: BÁC SĨ GIẢ (09:52 - '+today+')</div><div><b>Kết quả HC:</b> ổn</div>':'<button>Kết quả / Nhận xét</button><em>Chưa có người nhận tin</em>')+'</div>').join(''),
   '–'];
  return t==='table'?'<tr>'+cells.map(c=>cell(t,c)).join('')+'</tr>':'<div class="row">'+cells.map(c=>cell(t,c)).join('')+'</div>';
}
async function load(){data=await (await fetch('/api')).json();draw()}
function draw(){
  const app=document.getElementById('app');
  if(!data.loggedIn){history.replaceState(0,'','/login');app.innerHTML='<h1>Đăng nhập</h1><input><input type="password">';return}
  if(location.pathname==='/login')history.replaceState(0,'','/');
  const mine=data.bell??data.invites.filter(i=>i.to.includes('Tim mạch')&&!i.done.includes('Tim mạch')).length;
  const head='<header><button><i class="pi pi-bell"></i>'+(mine?'<span class="p-badge">'+mine+'</span>':'')+'</button><span>TÀI KHOẢN GIẢ</span></header>';
  if(location.pathname==='/'){app.innerHTML=head+'<h1>Dashboard</h1><div><div>TỔNG LƯỢT MỜI</div><div>0</div></div>';return}
  const t=data.layout,size=data.pageSize,all=data.invites,last=Math.max(0,Math.ceil(all.length/size)-1);page=Math.min(page,last);
  const shown=all.slice(page*size,page*size+size).map((i,k)=>row(i,page*size+k+1,t)).join('');
  const heads=['STT','Ngày / Giờ','MHS / Họ tên / Ngày sinh','Chẩn đoán & Vấn đề mời HC','Khoa mời → Khoa được mời','Điều phối, Kết quả & Nhận xét Hội chẩn','Ghi chú'];
  app.innerHTML=head+'<h1>Quản lý Hội chẩn Liên khoa (Tại giường)</h1><button id="reload"><i class="pi pi-refresh"></i> <span>Tải lại</span></button>'
   +'<div class="cards"><div><div>TỔNG LƯỢT MỜI</div><div>'+all.length+'</div></div><div><div><i class="pi"></i>CA KHẨN</div><div>'+all.filter(i=>i.urgent).length+'</div></div><div><div>CHỜ BÁO TIN</div><div>9</div></div></div>'
   +'<label>Khoa được mời</label><select><option>Tất cả khoa được mời</option><option>Tim mạch</option></select><label><input type="checkbox">Chỉ hiển thị ca KHẨN (X)</label>'
   +(t==='table'?'<table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+shown+'</tbody></table>':'<div><div class="row">'+heads.map(h=>'<div>'+h+'</div>').join('')+'</div>'+shown+'</div>')
   +'<nav class="p-paginator"><button class="p-paginator-next disabled:opacity-50 '+(page===last?'p-disabled':'')+'" '+(page===last?'disabled':'')+'><svg class="p-paginator-next-icon" width="10" height="10"><rect width="10" height="10"/></svg></button></nav>';
  document.getElementById('reload').onclick=()=>setTimeout(load,300);
  document.querySelector('.p-paginator-next').onclick=()=>{page++;setTimeout(draw,200)};
}
setTimeout(load,400);
</script></body></html>`;
