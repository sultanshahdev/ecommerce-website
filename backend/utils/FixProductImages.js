// Replaces broken / placeholder product images with real product photos.
// The old dummyjson image links (e.g. .../product-images/1/thumbnail.jpg) no longer work,
// and the seed data uses placehold.co placeholders. This runs on server start and only
// touches products that still have one of those images, so running it again is harmless.

const Product = require("../models/Product")

const CDN = "https://cdn.dummyjson.com/product-images"

// available photos per (new) dummyjson category
const photos = {
    "smartphones": ["iphone-x", "samsung-galaxy-s10", "oppo-f19-pro-plus", "iphone-13-pro", "realme-xt", "samsung-galaxy-s8", "vivo-x21", "oppo-k1", "realme-x", "vivo-v9", "iphone-6", "samsung-galaxy-s7", "oppo-a57", "realme-c35", "vivo-s1", "iphone-5s"],
    "laptops": ["apple-macbook-pro-14-inch-space-grey", "asus-zenbook-pro-dual-screen-laptop", "huawei-matebook-x-pro", "lenovo-yoga-920", "new-dell-xps-13-9300-laptop"],
    "fragrances": ["calvin-klein-ck-one", "chanel-coco-noir-eau-de", "dior-j'adore", "dolce-shine-eau-de", "gucci-bloom-eau-de"],
    "skin-care": ["attitude-super-leaves-hand-soap", "olay-ultra-moisture-shea-butter-body-wash", "vaseline-men-body-and-face-lotion"],
    "beauty": ["essence-mascara-lash-princess", "eyeshadow-palette-with-mirror", "powder-canister", "red-lipstick", "red-nail-polish"],
    "groceries": ["apple", "honey-jar", "nescafe-coffee", "juice", "rice", "cooking-oil", "milk", "eggs", "strawberry", "kiwi", "lemon", "potatoes", "protein-powder", "soft-drinks", "water", "ice-cream", "mulberry", "red-onions", "cucumber", "green-bell-pepper", "green-chili-pepper", "tissue-paper-box", "beef-steak", "chicken-meat", "fish-steak", "cat-food", "dog-food"],
    "home-decoration": ["decoration-swing", "family-tree-photo-frame", "house-showpiece-plant", "plant-pot", "table-lamp"],
    "furniture": ["annibale-colombo-bed", "annibale-colombo-sofa", "bedside-table-african-cherry", "knoll-saarinen-executive-conference-chair", "wooden-bathroom-sink-with-mirror"],
    "tops": ["blue-frock", "girl-summer-dress", "gray-dress", "short-frock", "tartan-dress"],
    "womens-dresses": ["black-women's-gown", "corset-leather-with-skirt", "corset-with-black-skirt", "dress-pea", "marni-red-&-black-suit"],
    "womens-shoes": ["calvin-klein-heel-shoes", "golden-shoes-woman", "pampi-shoes", "red-shoes", "black-&-brown-slipper"],
    "mens-shirts": ["blue-&-black-check-shirt", "gigabyte-aorus-men-tshirt", "man-plaid-shirt", "man-short-sleeve-shirt", "men-check-shirt"],
    "mens-shoes": ["nike-air-jordan-1-red-and-black", "puma-future-rider-trainers", "sports-sneakers-off-white-&-red", "nike-baseball-cleats", "sports-sneakers-off-white-red"],
    "mens-watches": ["rolex-submariner-watch", "longines-master-collection", "rolex-datejust", "brown-leather-belt-watch", "rolex-cellini-date-black-dial", "rolex-cellini-moonphase"],
    "womens-watches": ["watch-gold-for-women", "rolex-datejust-women", "iwc-ingenieur-automatic-steel", "women's-wrist-watch", "rolex-cellini-moonphase"],
    "womens-bags": ["prada-women-bag", "blue-women's-handbag", "heshe-women's-leather-bag", "women-handbag-black", "white-faux-leather-backpack"],
    "womens-jewellery": ["green-crystal-earring", "green-oval-earring", "tropical-earring"],
    "sunglasses": ["black-sun-glasses", "classic-sun-glasses", "green-and-black-glasses", "party-glasses", "sunglasses"],
    "vehicle": ["charger-sxt-rwd", "300-touring", "dodge-hornet-gt-plus", "durango-sxt-rwd", "pacifica-touring"],
    "motorcycle": ["kawasaki-z800", "sportbike-motorcycle", "motogp-ci.h1", "scooter-motorcycle", "generic-motorcycle"],
    "lighting": ["home-decoration/table-lamp", "mobile-accessories/selfie-lamp-with-iphone"],
}

// our category name -> photo category above
const categoryMap = {
    "skincare": ["skin-care", "beauty"],
    "automotive": ["vehicle"],
}

// hand-picked photos for products whose names don't match any photo well
const titleOverrides = [
    ["daal", "groceries/rice"],
    ["macaroni", "groceries/cooking-oil"],
    ["orange essence", "groceries/juice"],
    ["muesli", "groceries/honey-jar"],
    ["bluetooth aux", "mobile-accessories/beats-flex-wireless-earphones"],
    ["car charger", "mobile-accessories/apple-iphone-charger"],
]

const isBroken = (url = "") =>
    /cdn\.dummyjson\.com\/product-images\/\d+\//.test(url) || url.includes("placehold.co")

const words = (text = "") => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(w => w.length > 1)

// list of "folder/slug" photo paths for one of our categories
const pathsFor = (categoryName) => {
    const sources = categoryMap[categoryName] || [categoryName]
    const paths = []
    sources.forEach(src => (photos[src] || []).forEach(slug => paths.push(slug.includes("/") ? slug : `${src}/${slug}`)))
    return paths.length ? paths : photos["home-decoration"].map(s => `home-decoration/${s}`)
}

// pick the photo whose name shares the most words with the product title, preferring unused ones
const pickPhoto = (title, paths, used) => {
    const titleWords = words(title)
    let best = null, bestScore = -1
    paths.forEach(path => {
        const score = words(path.split("/")[1]).filter(w => titleWords.includes(w)).length * 2 + (used.has(path) ? 0 : 1)
        if (score > bestScore) { best = path; bestScore = score }
    })
    used.add(best)
    return best
}

exports.fixProductImages = async () => {
    try {
        const products = await Product.find({}).populate("category").sort({ _id: 1 }).lean()
        const toFix = products.filter(p => isBroken(p.thumbnail) || (p.images || []).some(isBroken))
        if (!toFix.length) return

        const usedByCategory = {}
        const updates = toFix.map(product => {
            const categoryName = product.category?.name || "home-decoration"
            usedByCategory[categoryName] = usedByCategory[categoryName] || new Set()
            const override = titleOverrides.find(([key]) => product.title.toLowerCase().includes(key))
            const path = override ? override[1] : pickPhoto(product.title, pathsFor(categoryName), usedByCategory[categoryName])
            return {
                updateOne: {
                    filter: { _id: product._id },
                    update: { thumbnail: `${CDN}/${path}/thumbnail.webp`, images: [`${CDN}/${path}/1.webp`, `${CDN}/${path}/thumbnail.webp`] },
                },
            }
        })

        // one round trip to the database for all products
        await Product.bulkWrite(updates)
        console.log(`fixProductImages: updated ${toFix.length} products`)
    } catch (error) {
        console.log("fixProductImages failed", error)
    }
}
