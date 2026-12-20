import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
  : null;

const nextConfig: NextConfig = {
  images: {
    remotePatterns: supabaseUrl
      ? [{
          protocol: supabaseUrl.protocol === "http:" ? "http" : "https",
          hostname: supabaseUrl.hostname
        }]
      : []
  }
};
export default nextConfig;
