// Hand-authored source for the demo marketplace. app/models/catalog.js turns
// this into exactly 50 demo vendors and 500 unique products (300 food, 200 items).
// Every vendor and product here is fictional demo data.
// Row format: 'Name|price|Tag,Tag'  (tags come from app/data/tags.js)

export const FOOD_CATEGORIES = [
  {
    key: 'filipino', label: 'Filipino Ulam', icon: 'bowl', baseTags: ['Filipino Food', 'Ulam'],
    stores: ["Lola Nena's Kusina", 'Bahay Kubo Eatery', 'Kainan sa Kanto'],
    rows: [
      'Chicken Adobo|145|Adobo,Chicken,Rice Meals', 'Pork Adobo|155|Adobo,Pork,Rice Meals', 'Pork Sinigang|185|Soup,Pork',
      'Shrimp Sinigang|225|Soup,Seafood', 'Kare-Kare|245|Beef', 'Beef Caldereta|220|Beef,Spicy Food', 'Bicol Express|165|Pork,Spicy Food',
      'Pinakbet|130|Vegetarian', 'Laing|120|Spicy Food,Vegetarian', 'Chicken Tinola|160|Chicken,Soup', 'Bulalo|295|Beef,Soup',
      'Lechon Kawali|195|Lechon,Pork', 'Crispy Pata|425|Pork', 'Lumpiang Shanghai|110|Lumpia,Pork', 'Pork Menudo|150|Pork',
      'Chicken Afritada|155|Chicken', 'Ginataang Kalabasa|115|Vegetarian,Vegan', 'Daing na Bangus|175|Grilled Fish,Seafood',
      'Tortang Talong|95|Egg Dishes,Vegetarian', 'Dinuguan|140|Pork',
    ],
  },
  {
    key: 'grill', label: 'Grill & Barbecue', icon: 'flame', baseTags: ['Barbecue', 'Filipino Food'],
    stores: ['Ihaw-Ihaw ni Mang Ben', 'Uling & Usok Grill', 'Inasal Republic'],
    rows: [
      'Pork BBQ Stick|35|Pork,Street Food', 'Chicken Inasal Paa|135|Chicken,Rice Meals', 'Chicken Inasal Pecho|145|Chicken,Rice Meals',
      'Inihaw na Liempo|185|Pork', 'Grilled Tilapia|160|Grilled Fish,Seafood', 'Grilled Pusit|220|Seafood', 'Isaw ng Manok (5 pcs)|50|Chicken,Street Food',
      'Betamax (5 pcs)|45|Street Food', 'Grilled Bangus Belly|210|Grilled Fish,Seafood', 'Barbecue Chicken Wings|165|Wings,Chicken',
      'Beef Kebab|175|Beef', 'Hotdog on Stick|30|Snacks,Street Food', 'Pork Belly Skewers|120|Pork', 'Grilled Hito|150|Grilled Fish',
      'Inihaw na Talong|60|Vegetarian', 'Grilled Corn|45|Snacks,Vegetarian', 'Barbecue Rice Platter|199|Rice Meals,Pork',
      'Grilled Tuna Panga|260|Seafood', 'Spicy Chicken Skewers|90|Spicy Food,Chicken', 'Grilled Pork Chop|155|Pork',
    ],
  },
  {
    key: 'noodles', label: 'Noodles & Pancit', icon: 'noodles', baseTags: ['Noodles'],
    stores: ['Pancitan ng Malabon', 'Mami House Cubao', 'Sabaw Noodle Bar'],
    rows: [
      'Pancit Canton|120|Pancit', 'Pancit Bihon|110|Pancit', 'Pancit Palabok|135|Pancit,Seafood', 'Pancit Malabon|155|Pancit,Seafood',
      'Sotanghon Guisado|115|Pancit', 'La Paz Batchoy|140|Soup,Pork', 'Lomi|125|Soup', 'Beef Mami|120|Soup,Beef', 'Chicken Mami|110|Soup,Chicken',
      'Pancit Habhab|95|Pancit,Street Food', 'Miki Bihon|120|Pancit', 'Sotanghon Soup|105|Soup', 'Pancit Luglug|140|Pancit',
      'Shrimp Canton|165|Pancit,Seafood', 'Tonkotsu Ramen|245|Japanese Food,Pork,Soup', 'Spicy Miso Ramen|255|Spicy Food,Japanese Food,Soup',
      'Beef Noodle Soup|175|Beef,Soup', 'Chow Mein|140|Pancit', 'Pancit Bato|125|Pancit', 'Kinalas|130|Soup',
    ],
  },
  {
    key: 'burgers', label: 'Burgers & Sandwiches', icon: 'burger', baseTags: ['Snacks'],
    stores: ['Bun & Patty Co.', 'Kanto Burger Stop', 'Sandwich Barkada'],
    rows: [
      'Classic Cheeseburger|129|Burgers,Beef', 'Double Bacon Burger|199|Burgers,Bacon,Beef', 'Mushroom Swiss Burger|179|Burgers,Beef',
      'Crispy Chicken Burger|139|Burgers,Chicken', 'Spicy Chicken Sandwich|149|Sandwiches,Spicy Food,Chicken', 'Club Sandwich|165|Sandwiches,Bacon',
      'Tuna Melt|135|Sandwiches,Seafood', 'Grilled Cheese Sandwich|99|Sandwiches,Vegetarian', 'Egg Sandwich|75|Sandwiches,Egg Dishes,Breakfast',
      'Ham and Cheese Pandesal|65|Sandwiches,Breakfast', 'Clubhouse Wrap|155|Sandwiches', 'Pulled Pork Sandwich|175|Sandwiches,Pork',
      'Veggie Burger|159|Burgers,Vegetarian,Vegan', 'Fish Fillet Burger|145|Burgers,Seafood', 'Hotdog Sandwich|85|Sandwiches',
      'Chicken Caesar Wrap|149|Salads,Chicken', 'French Fries Large|89|Vegetarian', 'Onion Rings|95|Vegetarian',
      'Burger Steak with Rice|119|Rice Meals,Beef', 'Chili Cheese Dog|115|Spicy Food',
    ],
  },
  {
    key: 'pizza', label: 'Pizza & Pasta', icon: 'pizza', baseTags: [],
    stores: ['Pizzeria Kalye', 'Sarap Pasta Hub', 'Oven Lokal'],
    rows: [
      'Pepperoni Pizza 12"|399|Pizza,Pork', 'Hawaiian Pizza 12"|389|Pizza,Fruit', 'Four Cheese Pizza 12"|419|Pizza,Vegetarian',
      'Veggie Supreme Pizza 12"|399|Pizza,Vegetarian', 'Meat Lovers Pizza 12"|449|Pizza,Beef,Pork', 'Garlic Shrimp Pizza 12"|469|Pizza,Seafood',
      'Margherita Pizza 10"|329|Pizza,Vegetarian', 'Filipino-Style Spaghetti|135|Pasta', 'Creamy Carbonara|165|Pasta,Bacon', 'Baked Macaroni|155|Pasta',
      'Pesto Pasta|175|Pasta,Vegetarian', 'Aglio Olio|160|Pasta,Spicy Food', 'Beef Lasagna|195|Pasta,Beef', 'Seafood Marinara|225|Pasta,Seafood',
      'Chicken Alfredo|185|Pasta,Chicken', 'Truffle Mushroom Pasta|215|Pasta,Vegetarian', 'Garlic Bread|75|Bakery,Snacks', 'Baked Ziti|175|Pasta',
      'Tuna Pesto Pasta|165|Pasta,Seafood', 'Spicy Sausage Pasta|185|Pasta,Spicy Food,Pork',
    ],
  },
  {
    key: 'bakery', label: 'Bakery & Kakanin', icon: 'bread', baseTags: ['Bakery'],
    stores: ['Panaderia de Sta. Rosa', 'Kakanin ni Aling Rosa', 'Hot Pandesal Corner'],
    rows: [
      'Pandesal (10 pcs)|40|Breakfast', 'Ensaymada|45|Breakfast', 'Spanish Bread (6 pcs)|60|Snacks', 'Cheese Bread (6 pcs)|60|Snacks',
      'Ube Pandesal (6 pcs)|75|Breakfast', 'Monay (4 pcs)|40|Breakfast', 'Pan de Coco (6 pcs)|60|Snacks', 'Bibingka|65|Kakanin',
      'Puto Cheese (6 pcs)|70|Kakanin', 'Kutsinta (6 pcs)|60|Kakanin', 'Sapin-Sapin|85|Kakanin,Desserts', 'Biko Slice|55|Kakanin',
      'Suman sa Lihiya|40|Kakanin', 'Cassava Cake Slice|50|Kakanin,Desserts', 'Ube Halaya Jar|180|Desserts', 'Hopia Mongo (6 pcs)|90|Snacks',
      'Mamon|35|Cakes', 'Banana Bread Loaf|160|Cakes,Fruit', 'Egg Pie Slice|45|Egg Dishes,Desserts', 'Pianono Roll|85|Cakes',
    ],
  },
  {
    key: 'desserts', label: 'Desserts & Halo-Halo', icon: 'icecream', baseTags: ['Desserts'],
    stores: ['Halo-Halo Haven', 'Matamis Dessert Bar', 'Sorbetes & Co.'],
    rows: [
      'Halo-Halo Special|145|Halo-Halo,Ice Cream', 'Leche Flan|95|Egg Dishes', 'Mais con Yelo|85|Snacks', 'Buko Pandan|90|Fruit',
      'Mango Float Slice|110|Fruit,Cakes', 'Ube Ice Cream Pint|220|Ice Cream', 'Mango Graham Cup|95|Fruit', 'Turon (3 pcs)|60|Street Food,Fruit',
      'Banana Cue (2 sticks)|40|Street Food,Fruit', 'Maja Blanca|70|Kakanin', 'Buko Salad Cup|85|Fruit,Salads', 'Taho Cup|35|Tofu,Street Food',
      'Chocolate Moist Cake Slice|120|Cakes', 'Ube Cheesecake Slice|150|Cakes', 'Mango Shake|99|Smoothies,Fruit', 'Avocado Ice Cream Cup|95|Ice Cream,Fruit',
      "Sago't Gulaman|45|Juice", 'Brazo de Mercedes Slice|110|Cakes', 'Crema de Fruta Slice|115|Cakes,Fruit', 'Ginataang Bilo-Bilo|80|Kakanin',
    ],
  },
  {
    key: 'drinks', label: 'Coffee & Milk Tea', icon: 'cup', baseTags: [],
    stores: ['Boba Barkada', 'Kapihan sa Plaza', 'Tea Tambayan'],
    rows: [
      'Classic Pearl Milk Tea|110|Milk Tea', 'Wintermelon Milk Tea|115|Milk Tea', 'Okinawa Milk Tea|120|Milk Tea', 'Taro Milk Tea|120|Milk Tea',
      'Brown Sugar Boba Milk|135|Milk Tea', 'Matcha Latte|145|Tea', 'Thai Milk Tea|115|Milk Tea,Tea', 'Hokkaido Milk Tea|120|Milk Tea',
      'Iced Spanish Latte|140|Coffee', 'Iced Americano|110|Coffee', 'Caramel Macchiato|155|Coffee', 'Cafe Mocha|150|Coffee',
      'Kapeng Barako|90|Coffee,Filipino Food', 'Hot Cappuccino|130|Coffee', 'Calamansi Juice|65|Juice,Fruit', 'Fresh Buko Juice|70|Juice,Fruit',
      'Strawberry Smoothie|125|Smoothies,Fruit', 'Lemon Iced Tea|75|Tea,Juice', 'Cold Brew Coffee|150|Coffee', 'Ube Latte|145|Coffee',
    ],
  },
  {
    key: 'asian', label: 'Japanese & Korean', icon: 'chopsticks', baseTags: [],
    stores: ['Sushi Sakay', 'Seoul Food Manila', 'Tokyo Bento Hub'],
    rows: [
      'California Maki (8 pcs)|195|Sushi,Japanese Food', 'Salmon Nigiri (4 pcs)|240|Sushi,Seafood,Japanese Food', 'Tuna Sashimi|285|Japanese Food,Seafood',
      'Chicken Teriyaki Bowl|185|Rice Meals,Chicken,Japanese Food', 'Katsudon|210|Pork,Rice Meals,Japanese Food', 'Ebi Tempura (5 pcs)|245|Seafood,Japanese Food',
      'Pork Gyoza (6 pcs)|145|Dim Sum,Pork', 'Takoyaki (6 pcs)|120|Street Food,Japanese Food', 'Bibimbap|225|Korean Food,Rice Meals',
      'Korean Fried Chicken (6 pcs)|265|Korean Food,Fried Chicken,Wings', 'Samgyeopsal Set|395|Korean Food,Pork', 'Tteokbokki|165|Korean Food,Spicy Food,Street Food',
      'Kimchi Fried Rice|175|Korean Food,Fried Rice,Spicy Food', 'Japchae|185|Korean Food,Noodles', 'Kimbap Roll|155|Korean Food',
      'Beef Bulgogi Bowl|235|Korean Food,Beef,Rice Meals', 'Miso Soup|65|Soup,Japanese Food,Tofu', 'Spicy Tuna Roll|215|Sushi,Spicy Food,Seafood',
      'Agedashi Tofu|125|Tofu,Japanese Food,Vegetarian', 'Dakgangjeong Bowl|205|Korean Food,Chicken,Rice Meals',
    ],
  },
  {
    key: 'silog', label: 'Silog & Rice Meals', icon: 'egg', baseTags: ['Silog', 'Rice Meals', 'Breakfast'],
    stores: ['Silog Station 24/7', 'Tapsihan ni Kuya', 'Almusal Express'],
    rows: [
      'Tapsilog|145|Beef,Fried Rice', 'Longsilog|125|Pork,Fried Rice', 'Tocilog|125|Pork,Fried Rice', 'Bangsilog|150|Seafood,Fried Rice',
      'Cornsilog|115|Beef,Fried Rice', 'Hotsilog|105|Fried Rice', 'Chicksilog|135|Chicken,Fried Rice', 'Spamsilog|140|Pork,Fried Rice',
      'Porksilog|140|Pork,Fried Rice', 'Bacsilog|135|Bacon,Fried Rice', 'Dangsilog|155|Seafood,Fried Rice', 'Shanghaisilog|125|Lumpia,Fried Rice',
      'Liemposilog|155|Pork,Fried Rice', 'Sisig Rice Bowl|150|Pork,Spicy Food', 'Garlic Fried Rice|45|Fried Rice,Vegetarian',
      'Adobo Flakes Silog|145|Adobo,Fried Rice', 'Embutido Silog|130|Pork,Fried Rice', 'Bistek Silog|155|Beef,Fried Rice',
      'Tuyo Silog|110|Seafood,Fried Rice', 'Fried Chicken with Rice|125|Fried Chicken,Chicken',
    ],
  },
];

export const ITEM_CATEGORIES = [
  {
    key: 'gadgets', label: 'Mobile & Gadgets', icon: 'phonedev', baseTags: [],
    stores: ['GadgetHub PH', 'Charge & Go Mobile'],
    rows: [
      'USB-C Fast Charger 20W|399|Cables and Chargers,Mobile Phones', 'Braided USB-C Cable 1m|149|Cables and Chargers', 'Lightning Cable 1m|199|Cables and Chargers',
      '10000mAh Power Bank|699|Power Banks', '20000mAh Power Bank|1099|Power Banks', 'True Wireless Earbuds|899|Headphones',
      'Over-Ear Headphones|1499|Headphones', 'Wired Earphones with Mic|199|Headphones', 'Clear Phone Case|149|Phone Cases,Mobile Phones',
      'Shockproof Phone Case|249|Phone Cases', 'Tempered Glass Screen Protector|129|Phone Cases,Mobile Phones', 'Wireless Mouse|349|Computer Accessories',
      'Mechanical Keyboard|1899|Computer Accessories,Gaming Accessories', 'Aluminum Laptop Stand|799|Computer Accessories', '64GB USB Flash Drive|299|Computer Accessories',
      'Mini Bluetooth Speaker|799|Headphones', 'Smartwatch Fitness Band|1299|Watches', 'Phone Tripod with Remote|449|Cameras,Mobile Phones',
      'AA Rechargeable Batteries (4 pcs)|349|Batteries', 'Wireless Gaming Controller|1299|Gaming Accessories',
    ],
  },
  {
    key: 'kitchen', label: 'Home & Kitchen', icon: 'pan', baseTags: [],
    stores: ['Kusina Essentials', 'Home Chef Depot'],
    rows: [
      'Non-Stick Frying Pan 26cm|699|Cookware', 'Stainless Steel Casserole|899|Cookware', 'Rice Cooker 1.8L|1499|Appliances',
      'Electric Kettle 1.7L|899|Appliances', 'Airtight Food Containers (5 pcs)|449|Kitchen Storage', 'Glass Food Storage Set|599|Kitchen Storage',
      'Insulated Tumbler 500ml|399|Drinkware', 'Ceramic Mug Set (4 pcs)|349|Drinkware', "Chef's Knife 8\"|549|Cookware", 'Bamboo Cutting Board|299|Cookware',
      'Silicone Spatula Set|249|Cookware', 'Dish Rack 2-Tier|499|Kitchen Storage', 'Water Pitcher 2L|199|Drinkware', 'Stainless Kawali 32cm|749|Cookware',
      'Air Fryer 4L|2899|Appliances', 'Hand Mixer|999|Appliances', 'Measuring Cups and Spoons|179|Cookware', 'Dishwashing Liquid 1L|129|Cleaning Supplies',
      'Kitchen Towels (3 pcs)|149|Cleaning Supplies', 'Spice Rack Organizer|349|Kitchen Storage',
    ],
  },
  {
    key: 'fashion', label: 'Fashion & Bags', icon: 'shirt', baseTags: [],
    stores: ['Ukay Moderno', 'Barkada Threads'],
    rows: [
      "Men's Cotton Crew Tee|249|Men’s Clothing", "Men's Polo Shirt|449|Men’s Clothing", "Men's Denim Jeans|899|Men’s Clothing", "Men's Chino Shorts|499|Men’s Clothing",
      "Women's Linen Blouse|499|Women’s Clothing", "Women's Midi Skirt|549|Women’s Clothing", "Women's Maxi Dress|799|Women’s Clothing", "Women's Cardigan|599|Women’s Clothing",
      'Canvas Sneakers|799|Footwear', 'Rubber Slippers|149|Footwear', 'Leather Sandals|699|Footwear', 'Canvas Tote Bag|299|Bags',
      'Laptop Backpack 15.6"|999|Backpacks,Bags', 'Crossbody Sling Bag|449|Bags', 'Polarized Sunglasses|399|Eyewear', 'Stainless Steel Necklace|349|Jewelry',
      'Analog Wristwatch|1199|Watches', 'Baseball Cap|249|Men’s Clothing', 'Bucket Hat|229|Women’s Clothing', 'Barong-Inspired Linen Shirt|1299|Men’s Clothing',
    ],
  },
  {
    key: 'beauty', label: 'Beauty & Personal Care', icon: 'sparkle', baseTags: [],
    stores: ['Ganda Beauty Shop', 'Fresh Glow Botika'],
    rows: [
      'Gentle Facial Cleanser 150ml|299|Skin Care', 'Sunscreen SPF50 50ml|399|Skin Care', 'Niacinamide Serum 30ml|449|Skin Care',
      'Moisturizing Cream 50g|349|Skin Care', 'Clay Mask 100g|279|Skin Care', 'Lip and Cheek Tint|199|Cosmetics', 'Matte Lipstick|249|Cosmetics',
      'BB Cream|299|Cosmetics,Skin Care', 'Eyebrow Pencil|149|Cosmetics', 'Volumizing Mascara|229|Cosmetics', 'Shampoo 400ml|199|Hair Care',
      'Conditioner 400ml|199|Hair Care', 'Argan Hair Oil 100ml|249|Hair Care', 'Body Wash 500ml|229|Bath and Body', 'Papaya Soap (3 bars)|129|Bath and Body,Skin Care',
      'Body Lotion 400ml|249|Bath and Body', 'Deodorant Roll-On|119|Bath and Body', 'Citrus Cologne 100ml|299|Bath and Body', 'Cotton Pads (100 pcs)|89|Skin Care',
      'Nail Polish Set|199|Cosmetics',
    ],
  },
  {
    key: 'school', label: 'School & Office', icon: 'pencil', baseTags: [],
    stores: ['Papel & Lapis Supplies', 'Office Mart Lokal'],
    rows: [
      'Spiral Notebook A5 (3 pcs)|129|School Supplies,Stationery', 'Ballpen Set (12 pcs)|99|Stationery,School Supplies', 'Gel Pens (10 colors)|149|Stationery',
      'Highlighters (6 pcs)|129|Stationery,Office Supplies', 'Colored Pencils (24 pcs)|189|Arts and Crafts,School Supplies', 'Crayons (16 pcs)|69|Arts and Crafts',
      'Watercolor Paint Set|249|Arts and Crafts', 'Scientific Calculator|699|School Supplies', 'Bond Paper A4 Ream|279|Office Supplies',
      'Stapler with Staples|159|Office Supplies', 'Sticky Notes Pack|89|Office Supplies,Stationery', 'Expanding File Folder|179|Office Supplies',
      'Desk Organizer|299|Office Supplies', 'Whiteboard Markers (4 pcs)|119|Office Supplies', 'Mini Whiteboard|249|School Supplies',
      'Zippered Pencil Case|149|School Supplies', "Kids' School Backpack|599|Backpacks,School Supplies", '2027 Daily Planner|349|Stationery',
      'Paperback Novel|399|Books', "Children's Story Book|199|Books",
    ],
  },
  {
    key: 'sports', label: 'Sports & Outdoors', icon: 'ball', baseTags: [],
    stores: ['Laro Sports Center', 'Takbo Active Gear'],
    rows: [
      'Basketball Size 7|899|Outdoor Gear', 'Volleyball|699|Outdoor Gear', 'Badminton Racket Set|799|Outdoor Gear', 'Shuttlecocks (6 pcs)|249|Outdoor Gear',
      'Yoga Mat 6mm|599|Fitness Equipment', 'Dumbbells 5kg Pair|1499|Fitness Equipment', 'Resistance Bands Set|349|Fitness Equipment', 'Speed Jump Rope|199|Fitness Equipment',
      'Running Shorts|399|Sportswear', 'Dri-Fit Training Shirt|449|Sportswear', 'Sports Water Bottle 1L|299|Drinkware', 'Microfiber Gym Towel|199|Fitness Equipment',
      'Camping Tent 2-Person|1999|Outdoor Gear', 'Hiking Backpack 30L|1299|Backpacks,Outdoor Gear', 'Bicycle Helmet|899|Outdoor Gear', 'Swimming Goggles|299|Eyewear',
      'Table Tennis Paddle Set|549|Outdoor Gear', 'Foam Roller|499|Fitness Equipment', 'Knee Support Sleeve|249|Fitness Equipment', 'Sports Socks (3 pairs)|199|Sportswear',
    ],
  },
  {
    key: 'pets', label: 'Pet Supplies', icon: 'paw', baseTags: ['Pet Supplies'],
    stores: ['Paws & Claws Petshop', "Aso't Pusa Supplies"],
    rows: [
      'Adult Dog Food 3kg|799|', 'Puppy Food 1.5kg|499|', 'Dry Cat Food 1.2kg|399|', 'Wet Cat Food (6 cans)|299|', 'Chicken Jerky Dog Treats|199|',
      'Cat Litter 10L|349|', 'Pet Shampoo 250ml|229|Bath and Body', 'Stainless Pet Bowl|149|', 'Dog Leash and Collar|299|', 'Cat Scratching Post|699|Furniture',
      'Pet Bed Medium|899|Bedding', 'Catnip Toy Mouse|99|Toys', 'Rope Chew Toy|129|Toys', 'Pet Carrier Bag|1199|Bags', 'Flea and Tick Spray|349|',
      'Pet Nail Clipper|179|', 'Bird Seed Mix 1kg|159|', 'Aquarium Fish Food|79|', 'Pet Grooming Brush|199|', 'Poop Bags (120 pcs)|149|Cleaning Supplies',
    ],
  },
  {
    key: 'hardware', label: 'Hardware & Auto', icon: 'wrench', baseTags: [],
    stores: ['Kanto Hardware & Tools', 'Pundar Builders Depot'],
    rows: [
      'Claw Hammer|299|Hand Tools', 'Screwdriver Set (6 pcs)|249|Hand Tools', 'Adjustable Wrench 10"|349|Hand Tools', 'Pliers Set (3 pcs)|399|Hand Tools',
      'Measuring Tape 5m|149|Hand Tools,DIY Supplies', 'Cordless Drill 12V|2499|DIY Supplies', 'Assorted Screws Box|129|DIY Supplies', 'Electrical Tape (3 rolls)|99|DIY Supplies',
      'Extension Cord 4-Gang|449|DIY Supplies', 'LED Bulb 9W (2 pcs)|159|Lighting', 'Rechargeable Flashlight|349|Lighting,Batteries', 'Paint Brush Set|149|DIY Supplies',
      'Latex Paint 1L White|299|DIY Supplies', 'Garden Hose 15m|599|Garden Tools', 'Pruning Shears|249|Garden Tools', 'Cotton Work Gloves|99|DIY Supplies,Garden Tools',
      'Motorcycle Phone Holder|349|Motorcycle Accessories,Mobile Phones', 'Half-Face Motorcycle Helmet|1499|Motorcycle Accessories', 'Car Air Freshener|129|Auto Accessories',
      'Portable Tire Inflator|1599|Auto Accessories,Motorcycle Accessories',
    ],
  },
  {
    key: 'baby', label: 'Baby & Kids', icon: 'baby', baseTags: [],
    stores: ['Baby Bulilit Store', 'Laruan Kids Corner'],
    rows: [
      'Baby Diapers Medium (40 pcs)|599|Baby Care', 'Baby Wipes (3 packs)|199|Baby Care', 'Feeding Bottle 8oz|249|Baby Care', 'Baby Lotion 200ml|189|Baby Care,Bath and Body',
      'Baby Bath Tub|499|Baby Care', 'Teether Set|149|Baby Care,Toys', 'Baby Onesies (3 pcs)|399|Baby Care', 'Soft Baby Blanket|349|Baby Care,Bedding',
      'Building Blocks (100 pcs)|499|Toys', 'Plush Teddy Bear|299|Toys', 'Toy Car Set|349|Toys', 'Jigsaw Puzzle 100 pcs|249|Toys',
      'Coloring Book with Crayons|129|Arts and Crafts,Toys', 'Kids Water Bottle|199|Drinkware', 'Kids Umbrella|229|Baby Care', 'Baby Monitor Camera|1999|Baby Care,Cameras',
      'Clip-On Stroller Fan|349|Baby Care', 'Spill-Proof Sippy Cup|179|Baby Care,Drinkware', 'Kids Rain Boots|399|Footwear', 'Shape Sorter Toy|279|Toys',
    ],
  },
  {
    key: 'decor', label: 'Home Decor & Living', icon: 'lamp', baseTags: [],
    stores: ['Bahay Ganda Home', 'Ilaw & Unan Living'],
    rows: [
      'LED Desk Lamp|599|Lighting', 'Warm String Lights 5m|249|Lighting,Home Decor', 'Bedside Table Lamp|799|Lighting', 'Throw Pillow Covers (2 pcs)|299|Home Decor',
      'Cotton Bedsheet Set Queen|999|Bedding', 'Memory Foam Pillow|699|Bedding', 'Blackout Curtain Panel|599|Home Decor', 'Minimalist Wall Clock|349|Home Decor',
      'Potted Snake Plant|399|Home Decor,Garden Tools', 'Picture Frame Set (3 pcs)|349|Home Decor', 'Foldable Storage Box|199|Storage Boxes', 'Plastic Drawer 3-Tier|899|Storage Boxes,Furniture',
      'Laundry Basket|249|Laundry Supplies', 'Clothes Hangers (12 pcs)|149|Laundry Supplies', 'Floor Rug 120x160|1299|Home Decor', 'Folding Stool|299|Furniture',
      'Shoe Rack 4-Tier|599|Furniture,Storage Boxes', 'Scented Soy Candle|249|Home Decor,Gift Wrap', 'Absorbent Bath Mat|199|Bath and Body', 'Round Wall Mirror|899|Home Decor',
    ],
  },
];

// Realistic sample delivery areas (Metro Manila and nearby).
export const AREAS = [
  'Poblacion, Makati City', 'Cubao, Quezon City', 'Malate, Manila', 'Kapitolyo, Pasig City', 'BGC, Taguig City',
  'Sampaloc, Manila', 'Marikina Heights, Marikina City', 'San Juan City', 'Mandaluyong City', 'Tandang Sora, Quezon City',
  'Malabon City', 'Paranaque City', 'Las Pinas City', 'Santa Rosa, Laguna', 'Antipolo City, Rizal',
];
