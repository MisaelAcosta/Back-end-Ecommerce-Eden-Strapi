import { createHash, timingSafeEqual } from "node:crypto";
const local = new Map<string,{count:number;until:number}>();
const catalogs = new Set(["products","variants","categories","sub-categories","temp-categories","block1s","block2s","globals","abouts"]);
const auth = new Set(["/api/auth/local","/api/auth/local/register","/api/auth/forgot-password","/api/auth/reset-password","/api/auth/change-password","/api/auth/email-confirmation","/api/auth/send-email-confirmation"]);
function internal(ctx) {
 const expected=process.env.EDEN_INTERNAL_SECRET || "";
 const actual=String(ctx.get("x-eden-internal") || "");
 return expected.length>=32 && Buffer.byteLength(actual)===Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(actual),Buffer.from(expected));
}
async function throttle(ctx,bucket,max,seconds) {
 const header=process.env.TRUSTED_CLIENT_IP_HEADER;
 const ip=header ? String(ctx.get(header)||"shared") : "shared";
 const key="eden:backend:"+createHash("sha256").update(bucket+":"+ip).digest("hex");
 const endpoint=process.env.RATE_LIMIT_REDIS_REST_URL,token=process.env.RATE_LIMIT_REDIS_REST_TOKEN;
 let count;
 if(endpoint&&token) {
  try {
   if(new URL(endpoint).protocol!=="https:")throw new Error();
   const res=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(["EVAL","local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n","1",key,String(seconds)]),signal:AbortSignal.timeout(3000)});
   const result=await res.json() as {result?:number;error?:unknown};
   if(!res.ok||result.error||!Number.isInteger(result.result))throw new Error();
   count=result.result;
  }catch{ctx.throw(503,"Servicio temporalmente no disponible.");}
 } else {
  if(process.env.NODE_ENV==="production")ctx.throw(503,"Servicio temporalmente no disponible.");
  const now=Date.now();for(const[k,v]of local)if(v.until<=now)local.delete(k);
  const entry=local.get(key)||{count:0,until:now+seconds*1000};count=++entry.count;local.set(key,entry);
 }
 if(count>max){ctx.set("Retry-After",String(seconds));ctx.throw(429,"Demasiadas solicitudes.");}
}
export default () => async (ctx,next) => {
 const path=ctx.path;
 if(/%|\\|\/\/|\/\.\.?\//.test(path))ctx.throw(400,"Ruta invalida.");
 const normal=path.replace(/\/+$/,"").toLowerCase();
 if(normal!==path && (normal.startsWith("/api")||normal.startsWith("/admin")))ctx.throw(400,"Ruta invalida.");
 if(normal.startsWith("/api/")) {
  // Block legacy query oracles even before upgrading the framework.
  const query=JSON.stringify(ctx.query||{}).toLowerCase();
  if(/resetpasswordtoken|confirmationtoken|createdby|updatedby|publishedby|"where"|"password"|"lookup"/.test(query))ctx.throw(400,"Consulta no permitida.");
  const trusted=internal(ctx);
  if(!trusted) {
   if(auth.has(normal)) {
    await throttle(ctx,"auth",10,300);
    if(normal.endsWith("/register")||normal.endsWith("/forgot-password")||normal.endsWith("/send-email-confirmation")) await throttle(ctx,"email",5,600);
    if(["/api/auth/local/register","/api/auth/reset-password","/api/auth/change-password"].includes(normal)) {
     const password=ctx.request.body?.password;
     if(typeof password!=="string"||password.length<12||Buffer.byteLength(password)>72)ctx.throw(400,"La contraseña debe tener al menos 12 caracteres y máximo 72 bytes.");
    }
    if(normal.endsWith("/register")) {
     const {username,email,password}=ctx.request.body||{};ctx.request.body={username,email,password};
    }
   } else if(normal==="/api/users/me"&&ctx.method==="GET") {
    await throttle(ctx,"me",120,60);
    if (ctx.query.populate) ctx.throw(400,"Consulta no permitida.");
   } else if(normal==="/api/account/profile"&&ctx.method==="PUT") {
    await throttle(ctx,"profile",20,60);
   } else {
    const collection=normal.split("/")[2];
    if(!["GET","HEAD","OPTIONS"].includes(ctx.method)||!catalogs.has(collection))ctx.throw(403,"Acceso no permitido.");
    await throttle(ctx,"catalog",300,60);
   }
  }
 }
 if(/^\/admin\/(login|forgot-password|reset-password|register|register-admin)$/.test(normal))await throttle(ctx,"admin-auth",5,300);
 // Never expose SMTP send/test or template editing while investigating the incident.
 if(normal.startsWith("/email") || (normal.startsWith("/users-permissions/email") && ctx.method !== "GET") || normal.startsWith("/order-dashboard/mailbox") || normal.startsWith("/content-type-builder/"))ctx.throw(403,"Funcionalidad restringida.");
 try {await next();} catch(error) {
  if((error as {status?:number}).status>=500){ctx.status=500;ctx.body={error:{status:500,message:"No se pudo completar la solicitud."}};return;}
  throw error;
 }
 if(normal.startsWith("/api/"))ctx.set("Cache-Control","no-store");
};
