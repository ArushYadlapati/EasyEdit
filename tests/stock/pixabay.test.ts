import { describe, expect, it } from "vitest";
import { isPixabayFile, pixabayDetailUrl, pixabaySearchUrl, readPixabayOne, readPixabaySearch } from "@/lib/stock/pixabay";

// Answers in the shape Pixabay's API documents.
const video = (over: Record<string, unknown> = {}) => ({
  id: 125,
  pageURL: "https://pixabay.com/videos/id-125/",
  type: "film",
  tags: "flowers, yellow, blossom, spring",
  duration: 12,
  videos: {
    large: { url: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_large.mp4", width: 3840, height: 2160, size: 26_000_000, thumbnail: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_large.jpg" },
    medium: { url: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.mp4", width: 1920, height: 1080, size: 6_615_235, thumbnail: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.jpg" },
    small: { url: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_small.mp4", width: 1280, height: 720, size: 3_000_000, thumbnail: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_small.jpg" },
    tiny: { url: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_tiny.mp4", width: 640, height: 360, size: 900_000, thumbnail: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_tiny.jpg" },
  },
  user_id: 1281706,
  user: "Coverr-Free-Footage",
  ...over,
});
const photo = (over: Record<string, unknown> = {}) => ({
  id: 195893,
  pageURL: "https://pixabay.com/photos/blossom-bloom-flower-195893/",
  type: "photo",
  tags: "blossom, bloom, flower",
  previewURL: "https://cdn.pixabay.com/photo/2013/10/15/09/12/flower-195893_150.jpg",
  webformatURL: "https://pixabay.com/get/35bbf209e13e39d2_640.jpg",
  largeImageURL: "https://pixabay.com/get/ed6a99fd0a76647_1280.jpg",
  imageWidth: 4000,
  imageHeight: 2250,
  user_id: 48777,
  user: "Josch13",
  ...over,
});

describe("Pixabay's addresses", () => {
  it("searches photos and videos with safe search, a page at a time, the key in the address", () => {
    const photos = new URL(pixabaySearchUrl("image", " red tulips ", 2, "K"));
    expect(photos.origin + photos.pathname).toBe("https://pixabay.com/api/");
    expect(Object.fromEntries(photos.searchParams)).toEqual({ key: "K", safesearch: "true", per_page: "20", page: "2", q: "red tulips", image_type: "photo" });
    const videos = new URL(pixabaySearchUrl("video", "", 1, "K"));
    expect(videos.pathname).toBe("/api/videos/");
    expect(videos.searchParams.has("q")).toBe(false);
    expect(pixabayDetailUrl("video", "125", "K")).toBe("https://pixabay.com/api/videos/?key=K&id=125");
  });
});

describe("a Pixabay video", () => {
  it("is read with its 1080p file, its length, a title from its tags, its maker and no credit", () => {
    expect(readPixabaySearch("video", { totalHits: 500, hits: [video()] }, 1)).toEqual({
      more: true,
      items: [
        {
          id: "pixabay:video:125",
          source: "pixabay",
          kind: "video",
          title: "flowers, yellow, blossom, spring",
          seconds: 12,
          width: 1920,
          height: 1080,
          by: "Coverr-Free-Footage",
          byUrl: "https://pixabay.com/users/Coverr-Free-Footage-1281706/",
          license: "Pixabay",
          credit: null,
          page: "https://pixabay.com/videos/id-125/",
          thumb: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.jpg",
          preview: null,
          file: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.mp4",
          fileName: "flowers-yellow-blossom-pixabay-125.mp4",
        },
      ],
    });
  });

  it("skips sizes Pixabay leaves empty, and takes the smallest when all are over 1080p", () => {
    const only4k = video({ videos: { large: video().videos.large, medium: { url: "", width: 0, height: 0, size: 0, thumbnail: "" } } });
    expect(readPixabaySearch("video", { hits: [only4k] }, 1).items[0]).toMatchObject({ width: 3840, file: video().videos.large.url, thumb: video().videos.large.thumbnail });
  });

  it("is left out with no file, or a file anywhere but Pixabay's servers", () => {
    const elsewhere = video({ videos: { medium: { ...video().videos.medium, url: "https://cdn.pixabay.com.evil.example/a.mp4" } } });
    expect(readPixabaySearch("video", { hits: [elsewhere, video({ videos: null }), video({ id: "x" }), null] }, 1).items).toEqual([]);
  });
});

describe("a Pixabay photo", () => {
  it("is read with its large picture, the 640 px one to show, and its size", () => {
    expect(readPixabaySearch("image", { totalHits: 21, hits: [photo()] }, 1)).toMatchObject({
      more: true,
      items: [{ id: "pixabay:image:195893", kind: "image", title: "blossom, bloom, flower", width: 4000, height: 2250, file: photo().largeImageURL, thumb: photo().webformatURL, fileName: "blossom-bloom-flower-pixabay-195893.jpg", license: "Pixabay" }],
    });
  });

  it("is left out when its file isn't a JPEG on Pixabay's servers", () => {
    expect(readPixabaySearch("image", { hits: [photo({ largeImageURL: "https://pixabay.com/get/x.png" }), photo({ largeImageURL: "https://evil.example/x.jpg" })] }, 1).items).toEqual([]);
  });

  it("reads one by its number, and says there is more only within the 500 results Pixabay answers", () => {
    expect(readPixabayOne("image", { hits: [photo()] })).toMatchObject({ id: "pixabay:image:195893" });
    expect(readPixabayOne("image", { hits: [] })).toBeNull();
    expect(readPixabaySearch("image", { totalHits: 40, hits: [] }, 2).more).toBe(false);
    expect(readPixabaySearch("image", { totalHits: 500, hits: [] }, 25).more).toBe(false);
    expect(readPixabaySearch("image", null, 1)).toEqual({ items: [], more: false });
  });

  it("may fetch from Pixabay's own servers only, over https", () => {
    expect(isPixabayFile("https://cdn.pixabay.com/video/a.mp4")).toBe(true);
    expect(isPixabayFile("https://pixabay.com/get/a.jpg")).toBe(true);
    for (const bad of ["http://cdn.pixabay.com/a.mp4", "https://pixabay.com.evil.example/a.jpg", "https://u@pixabay.com/a.jpg"]) expect(isPixabayFile(bad), bad).toBe(false);
  });
});
