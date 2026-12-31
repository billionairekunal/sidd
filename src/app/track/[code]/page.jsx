import TrackTruck from "@/views/TrackTruck";

export const metadata = { title: "Track your truck | Siddheshwar Transport", robots: { index: false, follow: false } };

// Open to anyone who has the link: no Guard.
export default async function Page({ params }) {
  const { code } = await params;
  return <TrackTruck code={code} />;
}
