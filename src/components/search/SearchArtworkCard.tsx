"use client";

import { useRouter } from "next/navigation";
import { ArtworkArtistName } from "@/components/artwork/ArtworkArtistName";
import { CroppedArtworkImage } from "@/components/artwork/CroppedArtworkImage";
import { setArtworkBack } from "@/lib/artworkBack";
import { formatIdentityPair } from "@/lib/identity/format";
import { readDisplayAdjust } from "@/lib/image/displayAdjust";
import { pickLocalizedArtworkTitle, pickLocalizedMedium } from "@/lib/i18n/pickLocalized";
import { useT } from "@/lib/i18n/useT";
import { searchArtworkHrefs } from "@/lib/search/artworkQuery";
import { searchCardShowsAsArtist } from "@/lib/search/credit";
import {
  getArtworkImageUrl,
  getExternalArtistClaim,
  type ArtworkWithLikes,
} from "@/lib/supabase/artworks";
import { claimedOnboardedArtist, personUnderArtworkTitle } from "@/lib/upload/artworkOwner";

type Props = {
  artwork: ArtworkWithLikes;
};

export function SearchArtworkCard({ artwork }: Props) {
  const router = useRouter();
  const { t, locale } = useT();
  const images = [...(artwork.artwork_images ?? [])].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  const first = images[0];
  const imageUrl = first ? getArtworkImageUrl(first.storage_path, "thumb") : null;
  const stored = artwork.profiles ?? null;
  const credited =
    personUnderArtworkTitle({
      storedArtist: stored,
      uploaderId: artwork.created_by ?? null,
      claimedArtist: claimedOnboardedArtist(artwork.claims, artwork.created_by ?? null),
    }) ?? stored;
  const externalClaim = getExternalArtistClaim(artwork);
  const isExternal = !!externalClaim;
  const externalRow = (externalClaim?.external_artists ?? null) as {
    display_name?: string | null;
    display_name_ko?: string | null;
    display_name_en?: string | null;
  } | null;
  const identity = isExternal
    ? {
        display_name: externalRow?.display_name ?? null,
        display_name_ko: externalRow?.display_name_ko ?? null,
        display_name_en: externalRow?.display_name_en ?? null,
        username: null,
      }
    : credited;
  const { primary: artistName } = formatIdentityPair(identity, t, locale);
  const artistUsername = isExternal ? "" : (credited?.username ?? "");
  const hrefs = searchArtworkHrefs({
    artworkId: artwork.id,
    artistUsername,
    artistIsExternal: isExternal,
  });
  const showArtist = searchCardShowsAsArtist(credited, isExternal);
  const title = pickLocalizedArtworkTitle(artwork, locale);
  const medium = pickLocalizedMedium(artwork, locale).trim();
  const titleLine = [title, artwork.year ? String(artwork.year) : ""].filter(Boolean).join(", ");

  function openArtwork() {
    setArtworkBack();
    router.push(hrefs.artworkHref);
  }

  return (
    <article>
      <button
        type="button"
        onClick={openArtwork}
        className="group block w-full text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        <div className="relative aspect-square w-full overflow-hidden bg-zinc-100">
          {imageUrl ? (
            <CroppedArtworkImage
              src={imageUrl}
              alt={title || ""}
              sizes="(max-width: 640px) 50vw, 320px"
              adjust={readDisplayAdjust(first?.display_adjust)}
              imgClassName="transition-transform duration-300 ease-out group-hover:scale-[1.01]"
            />
          ) : null}
        </div>
      </button>
      <div className="mt-2" data-search-artwork-caption data-artist-profile={hrefs.artistHref ?? ""}>
        {showArtist && artistName ? (
          <ArtworkArtistName
            name={artistName}
            isExternal={isExternal}
            artistUsername={artistUsername}
            uploader={stored}
            className="block truncate text-sm text-zinc-900 hover:underline"
          />
        ) : null}
        {titleLine || medium ? (
          <button type="button" onClick={openArtwork} className="mt-0.5 block w-full text-left">
            {titleLine ? <p className="text-sm text-zinc-800">{titleLine}</p> : null}
            {medium ? <p className="text-sm text-zinc-700">{medium}</p> : null}
          </button>
        ) : null}
      </div>
    </article>
  );
}
