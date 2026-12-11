import { timingSafeEqual } from "node:crypto";
const catalogs = new Set(["products","variants","categories","sub-categories","temp-categories","block1s","block2s","globals","abouts"]);
const auth = new Set(["/api/auth/local","/api/auth/local/register","/api/auth/forgot-password","/api/auth/reset-password","/api/auth/change-password","/api/auth/email-confirmation","/api/auth/send-email-confirmation"]);
function internal(ctx) {
 const expected=process.env.EDEN_INTERNAL_SECRET || "";
 const actual=String(ctx.get("x-eden-internal") || "");
 return expected.length>=32 && Buffer.byteLength(actual)===Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(actual),Buffer.from(expected));
}
export default () => async (ctx,next) => {
 const path=ctx.path;
 if(/%|\\|\/\/|\/\.\.?\//.test(path))ctx.throw(400,"Ruta invalida.");
 const normal=path.replace(/\/+$/,"").toLowerCase();
 // Built admin bundles have case-sensitive hashed filenames. Keep strict checks
 // for API/admin routes, but permit direct static bundle requests with mixed case.
 const adminAsset = ctx.method === "GET" && /^\/admin\/[A-Za-z0-9_-]+\.(?:js|css|map|woff2?|ttf|svg|png|webp|ico)$/.test(path);
 if(normal!==path && (normal.startsWith("/api")||normal.startsWith("/admin")) && !adminAsset)ctx.throw(400,"Ruta invalida.");
 if(normal.startsWith("/api/")) {
  // Block legacy query oracles even before upgrading the framework.
  const query=JSON.stringify(ctx.query||{}).toLowerCase();
  if(/resetpasswordtoken|confirmationtoken|createdby|updatedby|publishedby|"where"|"password"|"lookup"/.test(query))ctx.throw(400,"Consulta no permitida.");
  const trusted=internal(ctx);
  if(normal==="/api/auth/local/register" && ctx.method==="POST") {
   const body=ctx.request.body || {};
   const domain=String(body.email || "").trim().toLowerCase().split("@").pop() || "";
   if(["example.com","example.org","example.net"].some((reserved)=>domain===reserved||domain.endsWith(`.${reserved}`)))ctx.throw(400,"Correo no permitido.");
   const settings=await strapi.store({type:"plugin",name:"users-permissions"}).get({key:"advanced"}) as {email_confirmation?:boolean} | null;
   if(settings?.email_confirmation!==true)ctx.throw(503,"Registro temporalmente no disponible.");
   const secret=process.env.TURNSTILE_SECRET_KEY;
   const token=body.turnstileToken;
   if(!secret || typeof token!=="string" || token.length===0 || token.length>2048)ctx.throw(403,"No se pudo verificar la solicitud.");
   const hostnames=(process.env.FRONTEND_URL || "http://localhost:3000").split(",").flatMap((url)=>{try{return [new URL(url.trim()).hostname];}catch{return [];}});
   let valid=false;
   try {
    const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
     method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({secret,response:token}),signal:AbortSignal.timeout(8000),
    });
    const result=await response.json() as {success?:boolean;hostname?:string;action?:string};
    valid=response.ok && result.success===true && result.action==="register" && !!result.hostname && hostnames.includes(result.hostname);
   } catch { valid=false; }
   if(!valid)ctx.throw(403,"No se pudo verificar la solicitud.");
   const {username,email,password}=body;ctx.request.body={username,email,password};
  }
  if(!trusted) {
   if(auth.has(normal)) {

    if(["/api/auth/local/register","/api/auth/reset-password","/api/auth/change-password"].includes(normal)) {
     const password=ctx.request.body?.password;
     if(typeof password!=="string"||password.length<12||Buffer.byteLength(password)>72)ctx.throw(400,"La contraseña debe tener al menos 12 caracteres y máximo 72 bytes.");
    }
    if(normal.endsWith("/register")) {
     const {username,email,password}=ctx.request.body||{};ctx.request.body={username,email,password};
    }
   } else if(normal==="/api/users/me"&&ctx.method==="GET") {

    if (ctx.query.populate) ctx.throw(400,"Consulta no permitida.");
   } else if(normal==="/api/account/profile"&&ctx.method==="PUT") {

   } else {
    const collection=normal.split("/")[2];
    if(!["GET","HEAD","OPTIONS"].includes(ctx.method)||!catalogs.has(collection))ctx.throw(403,"Acceso no permitido.");

   }
  }
 }

 // Never expose SMTP send/test or template editing while investigating the incident.
 if(normal.startsWith("/email") || (normal.startsWith("/users-permissions/email") && ctx.method !== "GET") || normal.startsWith("/order-dashboard/mailbox") || normal.startsWith("/content-type-builder/"))ctx.throw(403,"Funcionalidad restringida.");
 try {await next();} catch(error) {
  if((error as {status?:number}).status>=500){ctx.status=500;ctx.body={error:{status:500,message:"No se pudo completar la solicitud."}};return;}
  throw error;
 }
 if(normal.startsWith("/api/"))ctx.set("Cache-Control","no-store");
};
