using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GearGrid.Migrations
{
    /// <inheritdoc />
    public partial class AddRentalOrderExpiry : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "ExpiresAt",
                table: "RentalOrders",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ExpiresAt",
                table: "RentalOrders");
        }
    }
}
