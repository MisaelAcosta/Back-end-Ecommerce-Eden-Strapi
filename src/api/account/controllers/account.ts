const strings=["nombre","rut","telefono","region","comuna","calle","numero","depto","nota"];
const booleans=["notifyWhatsapp","notifyEmail"];
export default {
 async profile(ctx) {
  const user=ctx.state.user;
  if(!user||user.blocked) return ctx.unauthorized();
  const body=ctx.request.body;
  if(!body||typeof body!=="object"||Array.isArray(body))return ctx.badRequest("Datos invalidos.");
  const allowed=new Set([...strings,...booleans]);
  if(Object.keys(body).some(k=>!allowed.has(k)))return ctx.badRequest("Campo no permitido.");
  const data:Record<string,string|boolean>={};
  for(const key of strings) {
   if(!(key in body))continue;
   if(typeof body[key]!=="string"||body[key].length>(key==="nota"?500:200))return ctx.badRequest("Datos invalidos.");
   data[key]=body[key].trim();
  }
  for(const key of booleans)if(key in body){if(typeof body[key]!=="boolean")return ctx.badRequest("Datos invalidos.");data[key]=body[key];}
  await strapi.db.query("plugin::users-permissions.user").update({where:{id:user.id},data});
  ctx.body={ok:true};
 }
};
