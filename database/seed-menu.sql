INSERT INTO menu_items (id, name, category, price)
VALUES (1, 'Aloo Samosa', 'Snacks', 20.00),
       (2, 'Paneer Grilled Sandwich', 'Snacks', 65.00),
       (3, 'Veg Poha', 'Breakfast', 35.00),
       (4, 'Chole Rice Bowl', 'Meals', 75.00),
       (5, 'Paneer Paratha', 'Meals', 60.00),
       (6, 'Masala Chai', 'Drinks', 15.00),
       (7, 'Cold Coffee', 'Drinks', 55.00)
ON DUPLICATE KEY UPDATE id = menu_items.id;
