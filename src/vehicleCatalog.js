// Central make/model catalogue shared by every vehicle-entry workflow.
// Keep the object order intentional: it becomes the order shown to users.
export const VEHICLE_CATALOG = Object.freeze({
  Toyota: ['Corolla', 'Prius', 'Aqua', 'Yaris', 'Vitz', 'Axio', 'Allion', 'Premio', 'Camry', 'RAV4', 'Hilux', 'Land Cruiser', 'Prado', 'Hiace'],
  Honda: ['Civic', 'Accord', 'Fit', 'Vezel', 'Grace', 'CR-V', 'HR-V', 'City', 'Freed', 'Shuttle'],
  Nissan: ['March', 'Sunny', 'Note', 'Tiida', 'X-Trail', 'Qashqai', 'Serena', 'Caravan', 'Navara'],
  Suzuki: ['Alto', 'Wagon R', 'Swift', 'Celerio', 'Baleno', 'Dzire', 'Every', 'Vitara', 'Jimny', 'S-Presso'],
  Mitsubishi: ['Lancer', 'Galant', 'Outlander', 'ASX', 'Pajero', 'Montero', 'Triton', 'Delica'],
  Mazda: ['Mazda 2', 'Mazda 3', 'Mazda 6', 'CX-3', 'CX-5', 'CX-30', 'CX-9', 'BT-50'],
  Hyundai: ['i10', 'i20', 'Accent', 'Elantra', 'Sonata', 'Tucson', 'Santa Fe', 'Creta', 'Venue', 'Staria'],
  Kia: ['Picanto', 'Rio', 'Cerato', 'Optima', 'Sportage', 'Sorento', 'Seltos', 'Carnival'],
  Ford: ['Fiesta', 'Focus', 'Mondeo', 'EcoSport', 'Escape', 'Everest', 'Ranger', 'Transit'],
  Volkswagen: ['Polo', 'Golf', 'Passat', 'Jetta', 'Tiguan', 'Touareg', 'T-Roc', 'Amarok'],
  BMW: ['1 Series', '3 Series', '5 Series', '7 Series', 'X1', 'X3', 'X5', 'X6'],
  'Mercedes-Benz': ['A-Class', 'C-Class', 'E-Class', 'S-Class', 'GLA', 'GLC', 'GLE', 'Sprinter'],
  Audi: ['A3', 'A4', 'A5', 'A6', 'A8', 'Q2', 'Q3', 'Q5', 'Q7', 'Q8'],
  'Land Rover': ['Defender', 'Discovery', 'Discovery Sport', 'Range Rover', 'Evoque'],
  Subaru: ['Impreza', 'Legacy', 'Forester', 'Outback', 'XV', 'WRX'],
  Peugeot: ['208', '308', '408', '508', '2008', '3008', '5008'],
  Renault: ['Clio', 'Megane', 'Fluence', 'Captur', 'Duster', 'Koleos'],
  MG: ['MG3', 'MG5', 'ZS', 'HS', 'RX5'],
  Tesla: ['Model 3', 'Model S', 'Model X', 'Model Y'],
  Volvo: ['S60', 'S90', 'XC40', 'XC60', 'XC90']
});

export const VEHICLE_MAKES = Object.freeze(Object.keys(VEHICLE_CATALOG));
export const modelsForMake = make => VEHICLE_CATALOG[make] || [];
