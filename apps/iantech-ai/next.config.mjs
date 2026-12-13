/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["mysql2", "pdf-parse", "mammoth", "exceljs"],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
