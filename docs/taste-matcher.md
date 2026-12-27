# Taste Matcher: scoring and attribute mapping

## Score (0–100)

| Preference | Points | How it is earned |
|---|---:|---|
| Heat | 20 | Full for the same level; one step away 2/3; two steps 1/3 |
| Tanginess | 20 | Full for the same level; one step away half |
| Oil | 20 | Only if the ingredient list names that oil |
| Hero ingredient | 25 | Full if the pickle has any one of the chosen heroes |
| Garlic | 15 | Matches the garlic choice |

The total is rounded. Missing information earns 0. Ties: more chosen heroes, then in stock, then name. Stock never changes a score.

"No garlic / Jain" hides pickles that contain garlic, or whose list only says "Spices"/"Masala".

Gold highlight (`TASTE_HIGHLIGHT_THRESHOLDS` in `services/tasteMatcher.ts`): 85 and above is strong, 70–84 is good, below 70 none.

## Where the attributes come from

Heat and tanginess are the catalogue labels. Oil, hero ingredients and garlic are read from the ingredient list. A main ingredient is the first one listed or one with a percentage. Attributes a manufacturer has marked `verified` replace all of these. None are verified today.

## The 56 pickles

Read from `supabase/new_customer_02_catalog_seed.sql`, whose names, categories, labels and ingredients matched the live catalogue row for row.

| Pickle | Heat | Tang | Oil | Hero | Garlic | Diet | Listed ingredients |
|---|---|---|---|---|---|---|---|
| Amla Heritage Pickle | Mild | Sharp | Groundnut | Amla | No | Veg | Indian Gooseberry (65%), Groundnut Oil, Fennel, Kalonji, Turmeric, Rock Salt. |
| Andhra Avakaya | Spicy | Sharp | Sesame | Mango | No | Veg | Raw Mango (62%), Cold-pressed Sesame Oil (18%), Guntur Red Chilli Powder, Mustard Seed Flour, Salt. |
| Andhra Tomato Pickle | Medium | Sharp | Groundnut | Tomato | Yes | Veg | Country Tomato (64%), Groundnut Oil, Tamarind Pulp, Chilli Powder, Garlic, Salt. |
| Beetroot Pickle | Mild | Balanced | Groundnut | — | No | Veg | Beetroot (72%), Vinegar, Black Pepper, Mustard, Salt, Groundnut Oil. |
| Boneless Chicken Pickle | Spicy | Sharp | Groundnut | — | Yes | Non-veg | Boneless Chicken (70%), Groundnut Oil, Ginger, Garlic, Red Chilli, Garam Masala, Salt. |
| Carrot Pickle | Medium | Balanced | Mustard | — | No | Veg | Carrot (70%), Mustard Oil, Mustard Seed Powder, Fennel, Salt, Turmeric. |
| Cauliflower Pickle | Medium | Balanced | Mustard | — | No | Veg | Cauliflower (70%), Mustard Oil, Fennel, Nigella, Chilli Powder, Salt. |
| Chicken Pickle | Extra spicy | Sharp | Groundnut | — | Yes | Non-veg | Chicken with Bone (65%), Cold-pressed Groundnut Oil, Ginger, Garlic, Guntur Chilli, Lemon, Salt. |
| Citron Pickle | Spicy | Sharp | **not listed** | Lemon | No | Veg | Citron (68%), Rock Salt, Chilli Powder, Mustard, Turmeric, Oil. |
| Classic Lemon Pickle | Medium | Sharp | Groundnut | Lemon | No | Veg | Seedless Lemon (68%), Rock Salt, Turmeric, Red Chilli Powder, Fenugreek, Groundnut Oil. |
| Coriander Pickle | Medium | Sharp | Groundnut | — | Yes | Veg | Coriander Leaves (60%), Green Chilli, Garlic, Lemon Juice, Groundnut Oil, Salt. |
| Cucumber Pickle | Mild | Balanced | **not listed** | — | No | Veg | Cucumber (72%), Vinegar, Mustard, Dill, Salt, Turmeric. |
| Curd Chilli Pickle | Medium | Balanced | Mustard | Chilli | No | Veg | Buttermilk soaked Chillies (70%), Salt, Rice Flour, Mustard Oil. |
| Curry Leaves Pickle | Medium | Balanced | Sesame | — | No | Veg | Curry Leaves (50%), Tamarind, Roasted Chana Dal, Chilli, Sesame Oil, Salt. |
| Cut Mango Pickle | Spicy | Sharp | Groundnut | Mango | No | Veg | Diced Raw Mango (60%), Groundnut Oil, Chilli Powder, Mustard, Fenugreek, Salt. |
| Dosakaya Pickle | Medium | Sharp | Sesame | — | No | Veg | Yellow Cucumber (70%), Mustard Powder, Salt, Fenugreek, Sesame Oil, Turmeric. |
| Drumstick Pickle | Medium | Balanced | **not listed** | — | No | Veg | Drumstick Pods (60%), Tamarind, Sesame Paste, Chilli Powder, Turmeric, Salt. |
| Fish Pickle | Spicy | Sharp | Groundnut | — | Yes | Non-veg | Boneless Fish (65%), Groundnut Oil, Mustard, Garlic, Chilli, Tamarind, Salt. |
| Garlic Mango Pickle | Spicy | Sharp | Sesame | Mango | Yes | Veg | Raw Mango (58%), Garlic Cloves (15%), Sesame Oil, Chilli Powder, Mustard, Salt. |
| Garlic Pickle | Spicy | Sharp | Sesame | — | Yes | Veg | Garlic Cloves (75%), Sesame Oil, Chilli Powder, Tamarind Extract, Salt, Fenugreek. |
| Ginger Pickle | Spicy | Sharp | Groundnut | — | No | Veg | Fresh Ginger (60%), Tamarind (18%), Jaggery, Chilli Powder, Groundnut Oil, Salt. |
| Gongura Chicken Pickle | Extra spicy | Sharp | Groundnut | Gongura | Yes | Non-veg | Chicken (55%), Gongura Leaves (25%), Groundnut Oil, Garlic, Chilli Powder, Salt. |
| Gongura Garlic Pickle | Spicy | Sharp | Sesame | Gongura | Yes | Veg | Gongura (50%), Garlic (20%), Sesame Oil, Chilli Powder, Fenugreek, Salt. |
| Gongura Mango Pickle | Spicy | Sharp | Groundnut | Mango, Gongura | No | Veg | Gongura (40%), Raw Mango (30%), Groundnut Oil, Chilli Powder, Mustard, Salt. |
| Gongura Pickle | Spicy | Sharp | Groundnut | Gongura | Yes | Veg | Red-stem Gongura Leaves (58%), Groundnut Oil, Guntur Red Chilli, Garlic, Mustard Seeds, Salt. |
| Gongura Prawn Pickle | Extra spicy | Sharp | Sesame | Gongura | Yes | Non-veg | Prawns (55%), Gongura Leaves (25%), Sesame Oil, Garlic, Chilli Powder, Salt. |
| Gooseberry Pickle | Medium | Sharp | **not listed** | Amla | No | Veg | Amla Berries (75%), Rock Salt, Green Chilli, Lemon Juice, Turmeric. |
| Green Chilli Pickle | Extra spicy | Balanced | **not listed** | Chilli | No | Veg | Green Chilli (60%), Lemon Juice, Crushed Mustard, Turmeric, Fenugreek, Salt. |
| Green Mango Thokku | Medium | Balanced | Sesame | Mango | No | Veg | Green Mango (65%), Jaggery (15%), Sesame Oil, Chilli Powder, Salt, Fenugreek. |
| Indian Olive Pickle | Medium | Sharp | Mustard | — | No | Veg | Indian Olive (70%), Mustard Oil, Mustard Powder, Fennel, Salt, Turmeric. |
| Jackfruit Pickle | Spicy | Sharp | Groundnut | — | No | Veg | Raw Jackfruit (68%), Groundnut Oil, Mustard Powder, Chilli, Fenugreek, Salt. |
| Kakarakaya Pickle | Spicy | Sharp | Sesame | — | No | Veg | Bitter Gourd (60%), Tamarind, Jaggery, Chilli Powder, Sesame Oil, Salt. |
| Lime Pickle | Medium | Sharp | **not listed** | Lemon | No | Veg | Whole Lime (70%), Salt, Turmeric, Chilli Powder, Fenugreek. |
| Magaya Pickle | Medium | Sharp | Groundnut | Mango | No | Veg | Raw Mango Shavings (65%), Salt, Mustard Seed Powder, Fenugreek, Groundnut Oil. |
| Mango Ginger Pickle | Spicy | Sharp | Groundnut | Mango | No | Veg | Raw Mango (45%), Mango Ginger (30%), Groundnut Oil, Chilli Powder, Salt. |
| Mango Thokku | Spicy | Sharp | Sesame | Mango | No | Veg | Grated Raw Mango (68%), Sesame Oil, Red Chilli Powder, Mustard Powder, Salt. |
| Mint Pickle | Spicy | Sharp | Sesame | — | No | Veg | Mint Leaves (60%), Tamarind, Green Chilli, Cumin, Sesame Oil, Salt. |
| Mixed Fruit Pickle | Mild | Balanced | **not listed** | Mango, Amla | **not confirmed** | Veg | Mixed Fruits (Mango, Amla, Hog Plum) (60%), Jaggery, Spices, Salt. |
| Mixed Vegetable Pickle | Medium | Balanced | Mustard | — | **not confirmed** | Veg | Mixed Vegetables (Carrot, Cauliflower, Turnip) (70%), Mustard Oil, Spices, Salt. |
| Mutton Pickle | Extra spicy | Sharp | Groundnut | — | Yes | Non-veg | Mutton (65%), Groundnut Oil, Ginger, Garlic, Black Pepper, Red Chilli, Salt. |
| Nalla Karam Pickle | Extra spicy | Balanced | Sesame | — | Yes | Veg | Roasted Urad Dal, Garlic, Roasted Red Chilli, Tamarind, Cumin, Salt, Sesame Oil. |
| Onion Pickle | Medium | Sharp | **not listed** | — | No | Veg | Baby Shallots (70%), Vinegar, Chilli Powder, Mustard, Salt, Oil. |
| Orange Peel Pickle | Medium | Sharp | Sesame | — | No | Veg | Orange Peel (55%), Tamarind Pulp, Jaggery, Chilli Powder, Sesame Oil, Salt. |
| Pandu Mirchi Pickle | Extra spicy | Sharp | Groundnut | Chilli | Yes | Veg | Ripe Red Chilli (60%), Tamarind (20%), Garlic, Salt, Groundnut Oil, Turmeric. |
| Prawn Pickle | Spicy | Sharp | Sesame | — | Yes | Non-veg | Sea Prawns (65%), Sesame Oil, Garlic, Chilli Powder, Tamarind, Salt, Turmeric. |
| Pulihora Gongura Pickle | Spicy | Sharp | Groundnut | Gongura | No | Veg | Gongura (60%), Groundnut Oil, Peanuts, Mustard, Dry Chilli, Curry Leaves, Salt. |
| Radish Pickle | Medium | Sharp | Groundnut | — | No | Veg | White Radish (74%), Mustard Seed Powder, Turmeric, Salt, Groundnut Oil. |
| Red Chilli Pickle | Extra spicy | Sharp | Sesame | Chilli | No | Veg | Red Chillies (55%), Tamarind Paste, Mustard, Fenugreek, Sesame Oil, Salt. |
| Ripe Mango Pickle | Medium | Balanced | Sesame | Mango | No | Veg | Ripe Mango (60%), Jaggery, Chilli Powder, Sesame Oil, Salt. |
| Spicy Lemon Pickle | Spicy | Sharp | **not listed** | Lemon | No | Veg | Lemon (65%), Guntur Chilli Powder (18%), Salt, Mustard, Fenugreek, Oil. |
| Stuffed Chilli Pickle | Spicy | Sharp | Sesame | Chilli | No | Veg | Green Chilli (62%), Mustard Powder, Fennel, Nigella, Lemon Juice, Sesame Oil. |
| Sweet Lemon Pickle | Mild | Balanced | **not listed** | Lemon | No | Veg | Lemon (60%), Jaggery (32%), Black Salt, Cumin, Ginger Powder. |
| Sweet Mango Pickle | Mild | Balanced | **not listed** | Mango | No | Veg | Raw Mango (55%), Organic Jaggery (35%), Cardamom, Clove, Rock Salt. |
| Tamarind Pickle | Medium | Sharp | Sesame | — | No | Veg | Tamarind Pulp (65%), Jaggery (20%), Mustard, Fenugreek, Sesame Oil, Salt. |
| Usirikaya Niluva Pickle | Medium | Sharp | Groundnut | Amla | No | Veg | Amla (70%), Mustard Powder, Fenugreek, Turmeric, Salt, Groundnut Oil. |
| Wood Apple Pickle | Medium | Sharp | Sesame | — | No | Veg | Wood Apple Pulp (65%), Sesame Oil, Chilli Powder, Mustard, Salt, Asafoetida. |

## Missing or uncertain

- **Oil not listed (11):** Citron Pickle, Cucumber Pickle, Drumstick Pickle, Gooseberry Pickle, Green Chilli Pickle, Lime Pickle, Mixed Fruit Pickle, Onion Pickle, Spicy Lemon Pickle, Sweet Lemon Pickle, Sweet Mango Pickle.
- **Garlic not confirmed (2):** Mixed Fruit Pickle, Mixed Vegetable Pickle.
- **No main ingredient among the six choices (26):** Beetroot Pickle, Boneless Chicken Pickle, Carrot Pickle, Cauliflower Pickle, Chicken Pickle, Coriander Pickle, Cucumber Pickle, Curry Leaves Pickle, Dosakaya Pickle, Drumstick Pickle, Fish Pickle, Garlic Pickle, Ginger Pickle, Indian Olive Pickle, Jackfruit Pickle, Kakarakaya Pickle, Mint Pickle, Mixed Vegetable Pickle, Mutton Pickle, Nalla Karam Pickle, Onion Pickle, Orange Peel Pickle, Prawn Pickle, Radish Pickle, Tamarind Pickle, Wood Apple Pickle.
- **No new front photo, older picture shown (3):** Gongura Prawn Pickle, Radish Pickle, Red Chilli Pickle.
- No pickle is labelled "Low" tanginess, so "Mildly tangy" can earn at most half the tanginess points.
- Heat and tanginess labels have not been taste-verified.

## The four test combinations (all pickles treated as in stock)

| Preferences | Checked | Shown | Strong | Good | Top three |
|---|---:|---:|---:|---:|---|
| Mild, Mildly tangy, Sesame oil, Mango, With garlic | 56 | 56 | 0 | 0 | Green Mango Thokku 68%; Ripe Mango Pickle 68%; Garlic Mango Pickle 67% |
| Spicy, Sharp & sour, Groundnut oil, Gongura, No garlic / Jain | 56 | 39 | 2 | 4 | Gongura Mango Pickle 100%; Pulihora Gongura Pickle 100%; Cut Mango Pickle 75% |
| Medium, Balanced, Mustard oil, Lemon + Amla, With garlic | 56 | 56 | 0 | 0 | Carrot Pickle 60%; Cauliflower Pickle 60%; Curd Chilli Pickle 60% |
| Extra spicy, Sharp & sour, Sesame oil, Mango + Chilli + Gongura, No garlic / Jain | 56 | 39 | 4 | 7 | Red Chilli Pickle 100%; Andhra Avakaya 93%; Mango Thokku 93% |
