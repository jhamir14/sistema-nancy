/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Reutiliza en el cliente las páginas ya visitadas durante 30 s, para que
    // volver a una pestaña sea instantáneo. Las Server Actions que llaman a
    // revalidatePath invalidan esta caché, así que tras un cobro o alta los datos se refrescan.
    staleTimes: {
      dynamic: 30,
    },
  },
};

export default nextConfig;
