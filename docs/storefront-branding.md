# Online store: identity and content

All of it is in **Gestão → Loja online** and changes for customers only after **Publicar**.

- **Colour**: used in the name, buttons and choices. White text has to be readable over it, so light colours are refused.
- **Logo and cover**: optional. Without them the store shows its name.
- **Photos**: send JPG, PNG or WebP. The browser crops and shrinks them before sending; place, camera and other hidden data are removed. Describe each photo for people who cannot see it.
- **Products without a photo** are drawn (owner request, 2026-12-25). The drawing is plainly a drawing, never a stand-in photo. See [below](#drawings).
- **Descriptions, other search words and declared information** belong to the store and do not change the menu. Write "vegetariano", "sem lactose" and the like only if the restaurant guarantees it. Primos never works this out from a recipe.
- **Banners and notice** can have a first and last day.
- **Texts** are plain text. Privacy, terms and cancellation start empty because they need the owner's decision and a professional's review.
- **Appear in search engines** starts off, and works only at the internet address.

Up to 300 MB of photos. Archive the ones out of use, then delete them to free space. Photos are in the database, so they make every copy larger. An older version brought back shows no picture where its photo was deleted.

## Drawings

The style is direction A, "Forno" (owner decision, 2026-12-26): volume and baked colours. `app/src/store/art.tsx` works out every shade from the colour chosen for the ingredient.

**Loja online → Desenhos** turns them on or off and says how each ingredient looks: a layer of the sandwich, an icon beside it, or nothing, with a colour. They start on.

- **Sandwiches** follow the published recipe, so a double one has two hamburgers. Leaving an ingredient out, or adding one, changes the customer's drawing.
- **Each layer has its texture:** melted cheese, leaves, slices, grilled meat and bacon. Sauces run between the layers. The bread can have sesame, or be smooth, sliced or French.
- **What the customer chooses**, such as the patties, has a place of its own in the order. With more units than places, the others go after the last repeat.
- **Hot dogs** are drawn when the bread has the look **Pão comprido**, with the chosen sausage. They are seen from the side (owner decision, 2026-12-26: direction B of a second proposal by Codex, with a loose pile of straw potatoes). Every topping has a place of its own, worked out from the product as it comes, so leaving one out moves nothing else. An ingredient with the look **Salsicha** is two short sausages, one on each half of the bread, and **Carne** is a long one, as linguiça. Half and half is one half of each. In the recipe, 1 or 2 un of salsicha are the same two sausages.
- **The order of the layers** follows the recipe until someone changes it in **Produtos**, with ↑ and ↓. An ingredient that leaves the recipe leaves the drawing, and a new one goes on top. What the customer chooses in a group, such as the patties, starts at the bottom, and each unit goes under its own repeat of the recipe: two patties with cheese twice are patty, cheese, patty, cheese. In a hot dog the sausage stays under the rest.
- **Add-ons in a sandwich** repeat its pattern: one more patty and one more cheese make patty, cheese, patty, cheese. It works for any ingredient drawn as a layer. One the sandwich did not have goes over each repeated layer, or on top when nothing repeats.
- **Pizzas** show the chosen flavours, one on each half, and keep their sizes against each other when the name says the centimetres.
- **On a pizza** each ingredient has a shape of its own, **Na pizza**: slices, rings, leaves, shreds, rays of catupiry and others. It is suggested from the name until someone chooses it. Add-ons appear on the half or the whole they were asked for, and what the customer leaves out disappears. Without cheese the sauce shows. A pizza sold without flavours to choose is drawn from its recipe when its **Desenho** is **Pizza**.
- **Sauces, corn, peas and the like** are icons beside the sandwich.
- **Drinks, portions and sweets** have simple figures, among them juice, coffee, a bowl, nuggets, onion rings and cake. The size follows the millilitres, litres or grams in the name, softened so small ones can be seen. Cheddar, bacon and the like are drawn over a portion. Choose one for a category or a product in **Produtos**.
- A **combo** is one picture of what it takes, whatever its name says: sandwiches and pizzas in front, drinks behind and portions at the side. Two of a product are drawn twice, up to four of each and six in all. On the menu it has a wide card. Another **Desenho** chosen for the combo or its category replaces the picture.
- A product with a photo shows it first. A sandwich or pizza has **Foto** and **Desenho**, and the first change goes to the drawing.

An ingredient nobody edited gets a look from common words in its name, and an unknown one a grey icon. Choices are kept by the ingredient's code, so renaming it changes nothing.

**What customers can find out:** the shapes and colours of all the ingredients, and the names of those they may leave out. Never amounts, costs, codes or the names of fixed ingredients. A recipe that must stay secret needs its ingredients set to **Não aparece**, or the product to **Sem desenho**.

On a product's page, what the customer adds drops into the drawing. A device set to reduce motion shows no movement. New figures reach a page opened before the update as the nearest one it knows.

The typeface is Bricolage Grotesque (OFL), kept in the store's own files.
