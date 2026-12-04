let count = 0
document.querySelector('#add').addEventListener('click', () => {
  document.querySelector('output').textContent = '片单：' + ++count
})
