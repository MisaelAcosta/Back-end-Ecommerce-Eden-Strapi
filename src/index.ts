export default {
 register() {
   if (process.env.NODE_ENV !== "production") return;
   for (const name of ["EDEN_INTERNAL_SECRET","ADMIN_JWT_SECRET","JWT_SECRET"]) {
     if (!process.env[name] || process.env[name].length < 32) throw new Error("Missing or weak security configuration: " + name);
   }
   for (const name of ["FRONTEND_URL","RATE_LIMIT_REDIS_REST_URL","RATE_LIMIT_REDIS_REST_TOKEN"]) {
     if (!process.env[name]) throw new Error("Missing security configuration: " + name);
   }
 },
 bootstrap() {},
};
