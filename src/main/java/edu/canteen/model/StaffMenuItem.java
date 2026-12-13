package edu.canteen.model;

import java.math.BigDecimal;

public record StaffMenuItem(long id, String name, String category, BigDecimal price, boolean available, boolean veg) {
}
