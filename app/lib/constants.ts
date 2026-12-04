import JobKompassLogo from "@/public/images/jobkompass_logo.svg"


const mainAssets = {
    logo: JobKompassLogo.src,
}

/** The JobKompass extension's Chrome Web Store listing. */
const CHROME_EXTENSION_URL = "https://chromewebstore.google.com/detail/jobkompass/kmfdbdkefgkjaljikhjjjlmbinkenafn"

/** JobKompass's own social accounts, shown in the footer. */
const SOCIAL_LINKS = {
    tiktok: "https://www.tiktok.com/@myjobkompass",
    instagram: "https://www.instagram.com/kompasstechnologies/",
    youtube: "https://www.youtube.com/@myjobkompass",
} as const

export { mainAssets, CHROME_EXTENSION_URL, SOCIAL_LINKS }