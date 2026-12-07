// config/plugins.ts

export default ({ env }) => ({
  "users-permissions": { config: { jwt: { expiresIn: "1h" }, register: { allowedFields: [] } } },
  "order-dashboard": {
    enabled: true,
    resolve: "./src/plugins/order-dashboard",
  },

  email: {
    config: {
      provider: "nodemailer",
      providerOptions: {
        disableFileAccess: true,
        disableUrlAccess: true,
        requireTLS: true,
        tls: { rejectUnauthorized: true },
        host: env("SMTP_HOST", "smtp.gmail.com"),
        port: env.int("SMTP_PORT", 587),
        auth: {
          user: env("SMTP_USERNAME"),
          pass: env("SMTP_PASSWORD"),
        },
      },
      settings: {
        defaultFrom: env("SMTP_FROM", "no-reply@eden.cl"),
        defaultReplyTo: env("SMTP_REPLY_TO", "no-reply@eden.cl"),
      },
    },
  },

  //  NUEVO provider para imágenes
  upload: {
    config: {
      provider: "cloudinary",
      providerOptions: {
        cloud_name: env("CLOUDINARY_NAME"),
        api_key: env("CLOUDINARY_KEY"),
        api_secret: env("CLOUDINARY_SECRET"),
      },
      actionOptions: {
        upload: {},
        delete: {},
      },
    },
  },
});
