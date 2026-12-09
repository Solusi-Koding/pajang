import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("robots.txt", "routes/robots.txt.ts"),
  route("sitemap.xml", "routes/sitemap.xml.ts"),

  route("p/:slug", "routes/store.product.tsx"),
  route("o/:id", "routes/store.order.tsx"),
  route("o/:id/kelas/:lessonId?", "routes/store.course.tsx"),
  route("o/:id/unduh/:fileId", "routes/store.download.ts"),
  route("o/:id/sertifikat", "routes/store.certificate.tsx"),
  route("media/*", "routes/media.ts"),
  route("go/*", "routes/store.go.ts"),
  route("katalog", "routes/store.catalog.tsx"),
  route("api/cari", "routes/api.search-log.ts"),

  route("api/auth/*", "routes/api.auth.ts"),
  route("api/upload", "routes/api.upload.ts"),
  route("mcp/:token?", "routes/api.mcp.ts"),
  route("masuk", "routes/auth.login.tsx"),
  route("daftar", "routes/auth.register.tsx"),
  route("keluar", "routes/auth.logout.ts"),
  route("lupa-password", "routes/auth.forgot.tsx"),
  route("atur-password", "routes/auth.reset.tsx"),
  route("mulai", "routes/onboarding.tsx"),
  route("siapkan", "routes/setup.tsx"),

  route("dasbor/bukti/:kind/:id", "routes/dash.proof.ts"),
  layout("routes/dash.tsx", [
    ...prefix("dasbor", [
      index("routes/dash.home.tsx"),
      route("order", "routes/dash.orders.tsx"),
      route("order/:id", "routes/dash.order.tsx"),
      route("produk", "routes/dash.products.tsx"),
      route("produk/baru", "routes/dash.product-new.tsx"),
      route("produk/:id", "routes/dash.product.tsx"),
      route("tampilan", "routes/dash.design.tsx"),
      route("pembayaran", "routes/dash.payment.tsx"),
      route("pengaturan", "routes/dash.settings.tsx"),
      route("promo", "routes/dash.promo.tsx"),
      route("ulasan", "routes/dash.reviews.tsx"),
      route("statistik", "routes/dash.stats.tsx"),
      route("checkin", "routes/dash.checkin.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
