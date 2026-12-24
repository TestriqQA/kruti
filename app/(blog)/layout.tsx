import Footer from "@/components/Footer";

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-kx-page font-kxb text-kx-ink antialiased">
      {children}
      <Footer />
    </div>
  );
}
