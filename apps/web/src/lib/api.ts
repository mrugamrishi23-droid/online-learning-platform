export const API=process.env.NEXT_PUBLIC_API_URL||'http://localhost:3001';
export function token(){if(typeof window==='undefined')return '';return localStorage.getItem('learning_token')||'';}
export async function api(path:string,init:RequestInit={}){
 const headers=new Headers(init.headers||{});headers.set('Content-Type','application/json');
 if(token())headers.set('Authorization',`Bearer ${token()}`);
 const response=await fetch(`${API}${path}`,{...init,headers,cache:'no-store'});
 if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.message||`Request failed (${response.status})`);}
 return response.status===204?null:response.json();
}
export function saveSession(data:any){localStorage.setItem('learning_token',data.token);localStorage.setItem('learning_user',JSON.stringify(data.user));}
