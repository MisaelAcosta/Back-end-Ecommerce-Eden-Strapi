const version=require('@strapi/strapi/package.json').version;
const [major,minor,patch]=version.split('.').map(Number);
if(major!==5||minor<65||!Number.isFinite(patch)){console.error('Security gate: install Strapi >=5.65.0 in the 5.x line and regenerate package-lock.json. Installed: '+version);process.exit(1);}
